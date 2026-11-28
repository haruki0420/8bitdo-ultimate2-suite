//! `.dat` firmware container parser (`no_std` + `alloc`).
//!
//! Official 8BitDo `.dat` firmware packages consist of one or more sections.
//! Each section starts with a 28-byte (`0x1C`) little-endian header followed
//! immediately by `payload_len` bytes of image data:
//!
//! | Offset | Size | Type | Field |
//! | --- | ---: | --- | --- |
//! | `+0x00` | 4 | `u32` | `version` (`firmwareFile_Version`) |
//! | `+0x04` | 4 | `u32` | `base_addr` (`load_base_addr`) |
//! | `+0x08` | 4 | `u32` | `payload_len` (`image_data_len`) |
//! | `+0x0C` | 4 | `u32` | `pid` (target product ID, e.g. `0x6010`, `0x600F`) |
//! | `+0x10` | 12 | `[u32; 3]` | `metadata` (build date / reserved fields) |

use alloc::vec::Vec;

use crate::error::Error;

/// Size of a `.dat` section header in bytes (`0x1C`).
pub const SECTION_HEADER_SIZE: usize = 0x1C;

/// Target PID for the auxiliary MCU section (`0x6010`).
pub const PID_UT2_BT_AUX: u32 = 0x6010;
/// Target PID for the main Ultimate 2 Bluetooth controller section (`0x600F`).
pub const PID_UT2_BT_MAIN: u32 = 0x600F;

/// Declared `.dat` `base_addr` for the auxiliary `0x6010` section.
pub const USB_OTA_AUX_FILE_BASE: u32 = 0x4000_4000;
/// Wire `offset` base used when erasing/writing the auxiliary `0x6010` section over USB.
pub const USB_OTA_AUX_WIRE_BASE: u32 = 0x4000_0000;
/// Maximum payload length for the auxiliary `0x6010` section (`8,704` bytes).
pub const USB_OTA_AUX_MAX_LEN: u32 = 0x2200;

/// Declared `.dat` `base_addr` for the main `0x600F` section.
pub const USB_OTA_MAIN_FILE_BASE: u32 = 0x0101_8000;
/// Exclusive upper bound of the main `0x600F` application flash window.
pub const USB_OTA_MAIN_FLASH_END: u32 = 0x0103_8C00;
/// Wire `offset` base used when erasing/writing the main `0x600F` section over USB.
pub const USB_OTA_MAIN_WIRE_BASE: u32 = 0x0000_0000;

/// Validated USB OTA wire-address mapping for a `.dat` firmware section.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct UsbOtaSectionPlan {
    /// Base offset sent in USB Bootloader `EraseFlash` / `WriteFirmware` packets.
    pub wire_base_addr: u32,
    /// `true` when `WriteFirmware` ACKs echo `chunk_len = 512` at 512-byte
    /// flash page boundaries (`0x6010` auxiliary section).
    pub uses_page_ack_exception: bool,
}

/// 28-byte little-endian header at the start of each `.dat` section.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FirmwareSectionHeader {
    /// Firmware version number (`firmwareFile_Version`, `+0x00`).
    pub version: u32,
    /// Target flash/RAM load base address (`load_base_addr`, `+0x04`).
    pub base_addr: u32,
    /// Payload size in bytes (`image_data_len`, `+0x08`).
    pub payload_len: u32,
    /// Target product ID (`+0x0C`, e.g. `0x6010` or `0x600F`).
    pub pid: u32,
    /// Remaining 12 bytes of section metadata (`+0x10..+0x1C`, e.g. `metadata[0] = 0x20250325`).
    pub metadata: [u32; 3],
}

impl FirmwareSectionHeader {
    /// Parse a 28-byte section header from the start of `bytes`.
    ///
    /// # Errors
    ///
    /// Returns [`Error::InvalidLength`] if `bytes.len() < SECTION_HEADER_SIZE`.
    pub fn parse(bytes: &[u8]) -> Result<Self, Error> {
        if bytes.len() < SECTION_HEADER_SIZE {
            return Err(Error::InvalidLength {
                expected: SECTION_HEADER_SIZE,
                actual: bytes.len(),
            });
        }
        Ok(Self {
            version: le_u32(&bytes[0x00..0x04]),
            base_addr: le_u32(&bytes[0x04..0x08]),
            payload_len: le_u32(&bytes[0x08..0x0C]),
            pid: le_u32(&bytes[0x0C..0x10]),
            metadata: [
                le_u32(&bytes[0x10..0x14]),
                le_u32(&bytes[0x14..0x18]),
                le_u32(&bytes[0x18..0x1C]),
            ],
        })
    }

    /// Serialize this section header into its 28-byte little-endian encoding.
    #[must_use]
    pub fn to_bytes(self) -> [u8; SECTION_HEADER_SIZE] {
        let mut out = [0u8; SECTION_HEADER_SIZE];
        out[0x00..0x04].copy_from_slice(&self.version.to_le_bytes());
        out[0x04..0x08].copy_from_slice(&self.base_addr.to_le_bytes());
        out[0x08..0x0C].copy_from_slice(&self.payload_len.to_le_bytes());
        out[0x0C..0x10].copy_from_slice(&self.pid.to_le_bytes());
        out[0x10..0x14].copy_from_slice(&self.metadata[0].to_le_bytes());
        out[0x14..0x18].copy_from_slice(&self.metadata[1].to_le_bytes());
        out[0x18..0x1C].copy_from_slice(&self.metadata[2].to_le_bytes());
        out
    }

    /// Validate and map this section header to its USB OTA wire plan.
    ///
    /// - `pid == 0x6010`: requires `base_addr == 0x4000_4000` and
    ///   `payload_len <= 0x2200`; maps to `wire_base_addr = 0x4000_0000` with
    ///   `uses_page_ack_exception = true`.
    /// - `pid == 0x600F`: requires `base_addr == 0x0101_8000` and
    ///   `base_addr + payload_len <= 0x0103_8C00`; maps to
    ///   `wire_base_addr = 0x0000_0000` with `uses_page_ack_exception = false`.
    ///
    /// # Errors
    ///
    /// Returns [`Error::EmptyFirmwareImage`] when `payload_len == 0`,
    /// [`Error::RangeOutOfBounds`] when the section exceeds its target window,
    /// or [`Error::InvalidFrame`] when `pid` or `base_addr` does not match the
    /// documented Ultimate 2 Bluetooth layout.
    pub fn usb_ota_plan(self) -> Result<UsbOtaSectionPlan, Error> {
        if self.payload_len == 0 {
            return Err(Error::EmptyFirmwareImage);
        }
        match self.pid {
            PID_UT2_BT_AUX => {
                if self.base_addr != USB_OTA_AUX_FILE_BASE {
                    return Err(Error::InvalidFrame(
                        "0x6010 section base_addr must be 0x4000_4000",
                    ));
                }
                if self.payload_len > USB_OTA_AUX_MAX_LEN {
                    return Err(Error::RangeOutOfBounds {
                        offset: u64::from(self.base_addr),
                        len: u64::from(self.payload_len),
                        limit: u64::from(USB_OTA_AUX_FILE_BASE) + u64::from(USB_OTA_AUX_MAX_LEN),
                    });
                }
                Ok(UsbOtaSectionPlan {
                    wire_base_addr: USB_OTA_AUX_WIRE_BASE,
                    uses_page_ack_exception: true,
                })
            }
            PID_UT2_BT_MAIN => {
                if self.base_addr != USB_OTA_MAIN_FILE_BASE {
                    return Err(Error::InvalidFrame(
                        "0x600F section base_addr must be 0x0101_8000",
                    ));
                }
                if u64::from(self.base_addr) + u64::from(self.payload_len)
                    > u64::from(USB_OTA_MAIN_FLASH_END)
                {
                    return Err(Error::RangeOutOfBounds {
                        offset: u64::from(self.base_addr),
                        len: u64::from(self.payload_len),
                        limit: u64::from(USB_OTA_MAIN_FLASH_END),
                    });
                }
                Ok(UsbOtaSectionPlan {
                    wire_base_addr: USB_OTA_MAIN_WIRE_BASE,
                    uses_page_ack_exception: false,
                })
            }
            _ => Err(Error::InvalidFrame(
                "unsupported PID for Ultimate 2 Bluetooth USB OTA",
            )),
        }
    }
}

/// One parsed section inside a `.dat` firmware container.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FirmwareSection<'a> {
    /// Byte offset of this section's 28-byte header inside the `.dat` container.
    pub offset: usize,
    /// Parsed 28-byte section header.
    pub header: FirmwareSectionHeader,
    /// Section payload slice (`header.payload_len` bytes).
    pub payload: &'a [u8],
}

impl FirmwareSection<'_> {
    /// Validate and map this section to its USB OTA wire plan.
    ///
    /// Delegates to [`FirmwareSectionHeader::usb_ota_plan`].
    pub fn usb_ota_plan(&self) -> Result<UsbOtaSectionPlan, Error> {
        self.header.usb_ota_plan()
    }
}

/// Parsed single- or multi-section `.dat` firmware container.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FirmwareContainer<'a> {
    sections: Vec<FirmwareSection<'a>>,
}

impl<'a> FirmwareContainer<'a> {
    /// Parse and boundary-validate all sections in a `.dat` container.
    ///
    /// Sections are packed back-to-back from byte `0` until the end of `dat`.
    ///
    /// # Errors
    ///
    /// Returns:
    /// - [`Error::EmptyFirmwareImage`] when `dat` is empty or any section has
    ///   `payload_len == 0`,
    /// - [`Error::AddressOverflow`] when `base_addr + payload_len` exceeds the
    ///   32-bit address space (`u32::MAX + 1`),
    /// - [`Error::PayloadTooLarge`] when `payload_len` does not fit in `usize`,
    /// - [`Error::InvalidLength`] when a section header or payload is
    ///   truncated.
    pub fn parse(dat: &'a [u8]) -> Result<Self, Error> {
        if dat.is_empty() {
            return Err(Error::EmptyFirmwareImage);
        }

        let mut sections = Vec::new();
        let mut cursor = 0usize;

        while cursor < dat.len() {
            let remaining = dat.len() - cursor;
            let header = FirmwareSectionHeader::parse(&dat[cursor..])?;
            if header.payload_len == 0 {
                return Err(Error::EmptyFirmwareImage);
            }
            if u64::from(header.base_addr) + u64::from(header.payload_len)
                > u64::from(u32::MAX) + 1
            {
                return Err(Error::AddressOverflow {
                    base: header.base_addr,
                    offset: u64::from(header.payload_len),
                });
            }

            let payload_len = usize::try_from(header.payload_len).map_err(|_| {
                Error::PayloadTooLarge {
                    max: usize::MAX,
                    actual: usize::MAX,
                }
            })?;
            let payload_start = cursor + SECTION_HEADER_SIZE;
            let section_total =
                SECTION_HEADER_SIZE
                    .checked_add(payload_len)
                    .ok_or(Error::InvalidLength {
                        expected: usize::MAX,
                        actual: remaining,
                    })?;
            if remaining < section_total {
                return Err(Error::InvalidLength {
                    expected: section_total,
                    actual: remaining,
                });
            }
            let payload_end = payload_start + payload_len;
            sections.push(FirmwareSection {
                offset: cursor,
                header,
                payload: &dat[payload_start..payload_end],
            });
            cursor = payload_end;
        }

        Ok(Self { sections })
    }

    /// All sections in container order.
    #[must_use]
    pub fn sections(&self) -> &[FirmwareSection<'a>] {
        &self.sections
    }

    /// Number of parsed sections.
    #[must_use]
    pub fn len(&self) -> usize {
        self.sections.len()
    }

    /// Always `false` for a parsed [`FirmwareContainer`].
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.sections.is_empty()
    }

    /// Find the first section targeting `pid`.
    #[must_use]
    pub fn find_by_pid(&self, pid: u32) -> Option<&FirmwareSection<'a>> {
        self.sections
            .iter()
            .find(|section| section.header.pid == pid)
    }

    /// Find the unique section targeting `pid`, rejecting duplicate PIDs.
    ///
    /// # Errors
    ///
    /// Returns [`Error::InvalidFrame`] if more than one section targets `pid`.
    pub fn find_unique_by_pid(&self, pid: u32) -> Result<Option<&FirmwareSection<'a>>, Error> {
        let mut found = None;
        for section in &self.sections {
            if section.header.pid == pid {
                if found.is_some() {
                    return Err(Error::InvalidFrame(
                        "duplicate firmware section PID in .dat container",
                    ));
                }
                found = Some(section);
            }
        }
        Ok(found)
    }
}

fn le_u32(bytes: &[u8]) -> u32 {
    u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build_section(header: FirmwareSectionHeader, fill: u8) -> Vec<u8> {
        let mut out = Vec::with_capacity(SECTION_HEADER_SIZE + header.payload_len as usize);
        out.extend_from_slice(&header.to_bytes());
        out.resize(SECTION_HEADER_SIZE + header.payload_len as usize, fill);
        out
    }

    #[test]
    fn parses_synthetic_v201_two_section_container() {
        let s0_hdr = FirmwareSectionHeader {
            version: 4,
            base_addr: 0x4000_4000,
            payload_len: 0x2200,
            pid: 0x6010,
            metadata: [0x2025_0325, 0, 0],
        };
        let s1_hdr = FirmwareSectionHeader {
            version: 0xC9,
            base_addr: 0x0101_8000,
            payload_len: 0x20C00,
            pid: 0x600F,
            metadata: [0, 0, 0],
        };

        let mut dat = build_section(s0_hdr, 0xAA);
        dat.extend_from_slice(&build_section(s1_hdr, 0x55));
        assert_eq!(dat.len(), 142_904);
        assert_eq!(dat.len(), 0x22E38);

        let container = FirmwareContainer::parse(&dat).unwrap();
        assert_eq!(container.len(), 2);
        assert!(!container.is_empty());

        let s0 = &container.sections()[0];
        assert_eq!(s0.offset, 0x0000);
        assert_eq!(s0.header, s0_hdr);
        assert_eq!(s0.payload.len(), 8_704);
        assert!(s0.payload.iter().all(|&b| b == 0xAA));

        let s1 = &container.sections()[1];
        assert_eq!(s1.offset, 0x221C);
        assert_eq!(s1.header, s1_hdr);
        assert_eq!(s1.payload.len(), 134_144);
        assert!(s1.payload.iter().all(|&b| b == 0x55));

        assert_eq!(container.find_by_pid(0x6010).unwrap().offset, 0x0000);
        assert_eq!(container.find_by_pid(0x600F).unwrap().offset, 0x221C);
        assert!(container.find_by_pid(0x6011).is_none());
    }

    #[test]
    fn parses_single_section_and_boundary_address() {
        let hdr = FirmwareSectionHeader {
            version: 1,
            base_addr: 0xFFFF_FF00,
            payload_len: 0x100,
            pid: 0x600F,
            metadata: [1, 2, 3],
        };
        let dat = build_section(hdr, 0x42);
        let container = FirmwareContainer::parse(&dat).unwrap();
        assert_eq!(container.len(), 1);
        assert_eq!(container.sections()[0].header, hdr);
    }

    #[test]
    fn rejects_empty_and_truncated_containers() {
        assert_eq!(
            FirmwareContainer::parse(&[]),
            Err(Error::EmptyFirmwareImage)
        );
        assert_eq!(
            FirmwareContainer::parse(&[0u8; SECTION_HEADER_SIZE - 1]),
            Err(Error::InvalidLength {
                expected: SECTION_HEADER_SIZE,
                actual: SECTION_HEADER_SIZE - 1,
            })
        );

        let zero_len_hdr = FirmwareSectionHeader {
            version: 1,
            base_addr: 0x0101_8000,
            payload_len: 0,
            pid: 0x600F,
            metadata: [0; 3],
        };
        assert_eq!(
            FirmwareContainer::parse(&zero_len_hdr.to_bytes()),
            Err(Error::EmptyFirmwareImage)
        );

        let hdr = FirmwareSectionHeader {
            version: 0xC9,
            base_addr: 0x0101_8000,
            payload_len: 64,
            pid: 0x600F,
            metadata: [0; 3],
        };
        let mut truncated_payload = build_section(hdr, 0x11);
        truncated_payload.pop();
        assert_eq!(
            FirmwareContainer::parse(&truncated_payload),
            Err(Error::InvalidLength {
                expected: SECTION_HEADER_SIZE + 64,
                actual: SECTION_HEADER_SIZE + 63,
            })
        );

        // Trailing bytes shorter than a second header must fail.
        let mut trailing_garbage = build_section(hdr, 0x11);
        trailing_garbage.extend_from_slice(&[0xFF; 4]);
        assert_eq!(
            FirmwareContainer::parse(&trailing_garbage),
            Err(Error::InvalidLength {
                expected: SECTION_HEADER_SIZE,
                actual: 4,
            })
        );
    }

    #[test]
    fn rejects_second_section_truncated_and_address_overflow() {
        let s0 = FirmwareSectionHeader {
            version: 4,
            base_addr: 0x4000_4000,
            payload_len: 32,
            pid: 0x6010,
            metadata: [0; 3],
        };
        let s1 = FirmwareSectionHeader {
            version: 0xC9,
            base_addr: 0x0101_8000,
            payload_len: 64,
            pid: 0x600F,
            metadata: [0; 3],
        };
        let mut dat = build_section(s0, 0x01);
        dat.extend_from_slice(&s1.to_bytes());
        dat.extend_from_slice(&[0x02; 16]);
        assert_eq!(
            FirmwareContainer::parse(&dat),
            Err(Error::InvalidLength {
                expected: SECTION_HEADER_SIZE + 64,
                actual: SECTION_HEADER_SIZE + 16,
            })
        );

        let overflow_hdr = FirmwareSectionHeader {
            version: 1,
            base_addr: 0xFFFF_FF00,
            payload_len: 0x101,
            pid: 0x600F,
            metadata: [0; 3],
        };
        let overflow_dat = build_section(overflow_hdr, 0);
        assert_eq!(
            FirmwareContainer::parse(&overflow_dat),
            Err(Error::AddressOverflow {
                base: 0xFFFF_FF00,
                offset: 0x101,
            })
        );
    }

    #[test]
    fn maps_v201_sections_to_usb_ota_plans_and_rejects_out_of_range() {
        let s0 = FirmwareSectionHeader {
            version: 4,
            base_addr: 0x4000_4000,
            payload_len: 0x2200,
            pid: 0x6010,
            metadata: [0x2025_0325, 0, 0],
        };
        let s1 = FirmwareSectionHeader {
            version: 0xC9,
            base_addr: 0x0101_8000,
            payload_len: 0x20C00,
            pid: 0x600F,
            metadata: [0, 0, 0],
        };
        let mut dat = build_section(s0, 0xAA);
        dat.extend_from_slice(&build_section(s1, 0x55));
        let container = FirmwareContainer::parse(&dat).unwrap();

        let p0 = container
            .find_unique_by_pid(0x6010)
            .unwrap()
            .unwrap()
            .usb_ota_plan()
            .unwrap();
        assert_eq!(
            p0,
            UsbOtaSectionPlan {
                wire_base_addr: 0x4000_0000,
                uses_page_ack_exception: true,
            }
        );

        let p1 = container
            .find_unique_by_pid(0x600F)
            .unwrap()
            .unwrap()
            .usb_ota_plan()
            .unwrap();
        assert_eq!(
            p1,
            UsbOtaSectionPlan {
                wire_base_addr: 0x0000_0000,
                uses_page_ack_exception: false,
            }
        );
        assert_eq!(container.find_unique_by_pid(0x6011).unwrap(), None);

        // Out-of-range auxiliary payload_len (> 0x2200).
        let bad_aux_len = FirmwareSectionHeader {
            payload_len: 0x2201,
            ..s0
        };
        assert!(matches!(
            bad_aux_len.usb_ota_plan(),
            Err(Error::RangeOutOfBounds { .. })
        ));

        // Wrong auxiliary base_addr.
        let bad_aux_base = FirmwareSectionHeader {
            base_addr: 0x4000_0000,
            ..s0
        };
        assert!(matches!(
            bad_aux_base.usb_ota_plan(),
            Err(Error::InvalidFrame(_))
        ));

        // Out-of-range main payload_len (exceeds 0x0103_8C00).
        let bad_main_len = FirmwareSectionHeader {
            payload_len: 0x20C01,
            ..s1
        };
        assert!(matches!(
            bad_main_len.usb_ota_plan(),
            Err(Error::RangeOutOfBounds { .. })
        ));

        // Wrong main base_addr and unsupported PID.
        let bad_main_base = FirmwareSectionHeader {
            base_addr: 0x0101_0000,
            ..s1
        };
        assert!(matches!(
            bad_main_base.usb_ota_plan(),
            Err(Error::InvalidFrame(_))
        ));
        let bad_pid = FirmwareSectionHeader { pid: 0x6012, ..s1 };
        assert!(matches!(
            bad_pid.usb_ota_plan(),
            Err(Error::InvalidFrame(_))
        ));
    }

    #[test]
    fn find_unique_by_pid_rejects_duplicate_sections() {
        let s = FirmwareSectionHeader {
            version: 0xC9,
            base_addr: 0x0101_8000,
            payload_len: 64,
            pid: 0x600F,
            metadata: [0; 3],
        };
        let mut dup = build_section(s, 0x11);
        dup.extend_from_slice(&build_section(s, 0x22));
        let container = FirmwareContainer::parse(&dup).unwrap();
        assert!(matches!(
            container.find_unique_by_pid(0x600F),
            Err(Error::InvalidFrame(_))
        ));
    }
}
