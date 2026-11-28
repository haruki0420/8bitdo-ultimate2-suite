//! 16-byte custom header (`cumstom_header_t`) and transport framing.
//!
//! The controller uses the same header over three transports, with different
//! wrappers:
//!
//! | Transport | Direction | Bytes |
//! | --- | --- | --- |
//! | BLE App (`"80ND"`) | TX | `0x04` + header + payload |
//! | BLE Bootloader (`"8bt"`) | TX | `0x05` + header + payload |
//! | BLE (`0x600F`) | RX | header + payload (no prefix) |
//! | USB HID App | TX | `0x81 0x04` + header + payload, padded to 65 bytes |
//! | USB HID App | RX | `0x02 0x04` + header + payload |

use alloc::vec::Vec;
use core::fmt;

use crate::crc::packet_crc16;
use crate::error::Error;

/// Size of `cumstom_header_t` in bytes.
pub const HEADER_SIZE: usize = 16;

/// Size of a USB HID report including the leading report ID byte.
pub const USB_REPORT_SIZE: usize = 65;

/// Size of a raw USB HID wire report (`64` bytes, without a leading `0x00` report ID).
pub const USB_WIRE_REPORT_SIZE: usize = 64;

/// Maximum payload carried by one USB HID macro report (`0x20`).
pub const USB_MAX_PAYLOAD: usize = 0x20;

/// Maximum payload carried by one USB HID App Mode configuration report (`0x2D`, 45 bytes).
pub const USB_APP_CONFIG_MAX_PAYLOAD: usize = 0x2D;

/// Maximum payload carried by one USB HID Bootloader report (`0x2E`, 46 bytes).
///
/// A 64-byte HID interrupt transfer carries `2` prefix bytes + `16`
/// [`CustomHeader`] bytes + up to `46` payload bytes.
pub const USB_BOOT_MAX_PAYLOAD: usize = 0x2E;

/// BLE App Mode packet prefix written before the header.
pub const BLE_APP_PREFIX: u8 = 0x04;

/// BLE Bootloader Mode packet prefix written before the header.
pub const BLE_BOOT_PREFIX: u8 = 0x05;

/// First two bytes of an App Mode USB HID report sent to the controller.
pub const USB_APP_TX_PREFIX: [u8; 2] = [0x81, 0x04];

/// First two bytes of an App Mode USB HID report received from the controller.
pub const USB_APP_RX_PREFIX: [u8; 2] = [0x02, 0x04];

/// First two bytes of a legacy Bootloader PID check USB HID report.
pub const USB_BOOT_RX_PREFIX: [u8; 2] = [0x00, 0x05];

/// First two bytes of a Bootloader USB HID report sent to the controller (`[0x81, 0x05]`).
pub const USB_BOOT_TX_REPORT_PREFIX: [u8; 2] = [0x81, 0x05];

/// First two bytes of a Bootloader USB HID report received from the controller (`[0x02, 0x05]`).
pub const USB_BOOT_RX_REPORT_PREFIX: [u8; 2] = [0x02, 0x05];

/// Which BLE channel a packet belongs to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PacketKind {
    /// App Mode (`"80ND"`, service `FF10`, characteristic `FF11`).
    App,
    /// Bootloader Mode (`"8bt"`, service `FF20`, characteristic `FF21`).
    Boot,
}

impl PacketKind {
    /// BLE prefix byte for this channel (`0x04` or `0x05`).
    #[must_use]
    pub const fn ble_prefix(self) -> u8 {
        match self {
            Self::App => BLE_APP_PREFIX,
            Self::Boot => BLE_BOOT_PREFIX,
        }
    }
}

/// The 16-byte header prepended to every command and response.
///
/// All multi-byte fields are little-endian.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct CustomHeader {
    /// Command ID (`0x0001` write config, `0x0002` read config, ...).
    pub cmd: u16,
    /// Sub-command, argument or slot selector.
    pub subcmd: u16,
    /// Number of payload bytes carried by this packet.
    pub chunk_len: u16,
    /// CRC-16/MODBUS of the payload, or `0` when unused.
    pub crc16: u16,
    /// Total transfer size in bytes.
    pub total_len: u32,
    /// Offset of this packet inside the total transfer.
    pub offset: u32,
}

impl CustomHeader {
    /// Build a header with `chunk_len = 0` and `crc16 = 0`.
    #[must_use]
    pub const fn new(cmd: u16, subcmd: u16, total_len: u32, offset: u32) -> Self {
        Self {
            cmd,
            subcmd,
            chunk_len: 0,
            crc16: 0,
            total_len,
            offset,
        }
    }

    /// Set `chunk_len` and return the updated header.
    #[must_use]
    pub const fn with_chunk_len(mut self, chunk_len: u16) -> Self {
        self.chunk_len = chunk_len;
        self
    }

    /// Set `chunk_len` from a payload and compute the packet CRC-16 over it.
    #[must_use]
    pub fn with_payload(mut self, payload: &[u8]) -> Self {
        self.chunk_len = payload.len() as u16;
        self.crc16 = packet_crc16(payload);
        self
    }

    /// Serialize the header to its 16-byte little-endian representation.
    #[must_use]
    pub fn to_bytes(self) -> [u8; HEADER_SIZE] {
        let mut out = [0u8; HEADER_SIZE];
        out[0..2].copy_from_slice(&self.cmd.to_le_bytes());
        out[2..4].copy_from_slice(&self.subcmd.to_le_bytes());
        out[4..6].copy_from_slice(&self.chunk_len.to_le_bytes());
        out[6..8].copy_from_slice(&self.crc16.to_le_bytes());
        out[8..12].copy_from_slice(&self.total_len.to_le_bytes());
        out[12..16].copy_from_slice(&self.offset.to_le_bytes());
        out
    }

    /// Parse a header from at least 16 bytes.
    pub fn parse(bytes: &[u8]) -> Result<Self, Error> {
        if bytes.len() < HEADER_SIZE {
            return Err(Error::InvalidLength {
                expected: HEADER_SIZE,
                actual: bytes.len(),
            });
        }
        Ok(Self {
            cmd: u16::from_le_bytes([bytes[0], bytes[1]]),
            subcmd: u16::from_le_bytes([bytes[2], bytes[3]]),
            chunk_len: u16::from_le_bytes([bytes[4], bytes[5]]),
            crc16: u16::from_le_bytes([bytes[6], bytes[7]]),
            total_len: u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]),
            offset: u32::from_le_bytes([bytes[12], bytes[13], bytes[14], bytes[15]]),
        })
    }
}

impl fmt::Display for CustomHeader {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "cmd=0x{:04X} subcmd=0x{:04X} chunk_len={} total_len=0x{:X} offset=0x{:X}",
            self.cmd, self.subcmd, self.chunk_len, self.total_len, self.offset
        )
    }
}

/// Encode a BLE write: 1-byte prefix + 16-byte header + payload.
///
/// The header's `chunk_len` must equal `payload.len()`. The controller does
/// not send the prefix back, so responses are decoded with
/// [`decode_app_response`].
pub fn encode_ble(
    kind: PacketKind,
    header: &CustomHeader,
    payload: &[u8],
) -> Result<Vec<u8>, Error> {
    if header.chunk_len as usize != payload.len() {
        return Err(Error::ChunkLenMismatch {
            declared: header.chunk_len,
            actual: payload.len(),
        });
    }
    let mut out = Vec::with_capacity(1 + HEADER_SIZE + payload.len());
    out.push(kind.ble_prefix());
    out.extend_from_slice(&header.to_bytes());
    out.extend_from_slice(payload);
    Ok(out)
}

/// Encode a BLE write for a payload-less command whose header declares a
/// non-zero `chunk_len`.
///
/// Only commands that declare a logical length without payload bytes may use
/// this path. The current example is `EraseBT2Macro` (`cmd 0x0104`), whose
/// official request sets `chunk_len = 0x1000` and sends no payload. Normal
/// commands must use [`encode_ble`], which enforces
/// `chunk_len == payload.len()`.
#[must_use]
pub fn encode_ble_payloadless(kind: PacketKind, header: &CustomHeader) -> Vec<u8> {
    let mut out = Vec::with_capacity(1 + HEADER_SIZE);
    out.push(kind.ble_prefix());
    out.extend_from_slice(&header.to_bytes());
    out
}

/// Prepend a leading `0x00` HID report ID byte to a 64-byte USB wire frame.
///
/// Use this when an OS HID API (such as Windows `WriteFile` or `hidapi` on
/// platforms requiring a 65-byte buffer) expects a `0x00` report ID prefix
/// ahead of the 64-byte wire frame.
#[must_use]
pub fn prepend_hid_report_id_zero(wire: &[u8; USB_WIRE_REPORT_SIZE]) -> [u8; USB_REPORT_SIZE] {
    let mut out = [0u8; USB_REPORT_SIZE];
    out[1..].copy_from_slice(wire);
    out
}

fn write_usb_report_bytes(
    dst: &mut [u8],
    prefix: [u8; 2],
    header: &CustomHeader,
    payload: &[u8],
) {
    dst[0] = prefix[0];
    dst[1] = prefix[1];
    dst[2..2 + HEADER_SIZE].copy_from_slice(&header.to_bytes());
    dst[2 + HEADER_SIZE..2 + HEADER_SIZE + payload.len()].copy_from_slice(payload);
}

fn encode_usb_wire_payloadless(prefix: [u8; 2], header: &CustomHeader) -> [u8; USB_WIRE_REPORT_SIZE] {
    let mut out = [0u8; USB_WIRE_REPORT_SIZE];
    write_usb_report_bytes(&mut out, prefix, header, &[]);
    out
}

fn encode_usb_wire_report(
    prefix: [u8; 2],
    max_payload: usize,
    header: &CustomHeader,
    payload: &[u8],
) -> Result<[u8; USB_WIRE_REPORT_SIZE], Error> {
    validate_usb_report_payload(max_payload, header, payload)?;
    let mut out = [0u8; USB_WIRE_REPORT_SIZE];
    write_usb_report_bytes(&mut out, prefix, header, payload);
    Ok(out)
}

fn validate_usb_report_payload(
    max_payload: usize,
    header: &CustomHeader,
    payload: &[u8],
) -> Result<(), Error> {
    if payload.len() > max_payload {
        return Err(Error::PayloadTooLarge {
            max: max_payload,
            actual: payload.len(),
        });
    }
    if header.chunk_len as usize != payload.len() {
        return Err(Error::ChunkLenMismatch {
            declared: header.chunk_len,
            actual: payload.len(),
        });
    }
    Ok(())
}

fn decode_usb_report_header<'a>(
    report: &'a [u8],
    expected_prefix: [u8; 2],
    frame_error: &'static str,
) -> Result<(CustomHeader, &'a [u8]), Error> {
    let data = if report.len() == USB_REPORT_SIZE {
        if report[0] != 0x00 {
            return Err(Error::InvalidFrame(
                "65-byte USB report must start with 0x00 report ID",
            ));
        }
        &report[1..]
    } else {
        report
    };
    if data.len() < 2 {
        return Err(Error::InvalidLength {
            expected: 2 + HEADER_SIZE,
            actual: data.len(),
        });
    }
    if data[0..2] != expected_prefix {
        return Err(Error::InvalidFrame(frame_error));
    }
    if data.len() < 2 + HEADER_SIZE {
        return Err(Error::InvalidLength {
            expected: 2 + HEADER_SIZE,
            actual: data.len(),
        });
    }
    let header = CustomHeader::parse(&data[2..])?;
    Ok((header, &data[2 + HEADER_SIZE..]))
}

fn decode_usb_report<'a>(
    report: &'a [u8],
    expected_prefix: [u8; 2],
    frame_error: &'static str,
) -> Result<(CustomHeader, &'a [u8]), Error> {
    let (header, rest) = decode_usb_report_header(report, expected_prefix, frame_error)?;
    let chunk_len = header.chunk_len as usize;
    if rest.len() < chunk_len {
        return Err(Error::InvalidLength {
            expected: 2 + HEADER_SIZE + chunk_len,
            actual: 2 + HEADER_SIZE + rest.len(),
        });
    }
    Ok((header, &rest[..chunk_len]))
}

/// Encode a payload-less command as a 65-byte App Mode USB HID report.
///
/// The declared `chunk_len` is preserved in the header, but no payload bytes
/// are written; the remaining report bytes are zero padding. See
/// [`crate::commands::Request::encode_ble_payloadless`] for the commands this
/// applies to.
#[must_use]
pub fn encode_usb_app_payloadless(header: &CustomHeader) -> [u8; USB_REPORT_SIZE] {
    let mut out = [0u8; USB_REPORT_SIZE];
    write_usb_report_bytes(&mut out, USB_APP_TX_PREFIX, header, &[]);
    out
}

/// Decode an App Mode BLE notification (`0x600F`: no prefix byte).
///
/// Returns the header and a slice containing exactly `chunk_len` payload
/// bytes. Trailing padding, if a stack delivers any, is ignored.
pub fn decode_app_response(data: &[u8]) -> Result<(CustomHeader, &[u8]), Error> {
    let header = CustomHeader::parse(data)?;
    let end = HEADER_SIZE + header.chunk_len as usize;
    if data.len() < end {
        return Err(Error::InvalidLength {
            expected: end,
            actual: data.len(),
        });
    }
    Ok((header, &data[HEADER_SIZE..end]))
}

/// Encode an App Mode USB HID macro report (65 bytes: report ID + 64-byte report).
///
/// `payload` is limited to 32 bytes (`0x20`, [`USB_MAX_PAYLOAD`]); the
/// remaining report bytes are zero padding.
pub fn encode_usb_app(
    header: &CustomHeader,
    payload: &[u8],
) -> Result<[u8; USB_REPORT_SIZE], Error> {
    validate_usb_report_payload(USB_MAX_PAYLOAD, header, payload)?;
    let mut out = [0u8; USB_REPORT_SIZE];
    write_usb_report_bytes(&mut out, USB_APP_TX_PREFIX, header, payload);
    Ok(out)
}

/// Encode an App Mode USB HID configuration report as a 64-byte wire frame
/// (up to 45 payload bytes, [`USB_APP_CONFIG_MAX_PAYLOAD`]).
///
/// Windows USB/2.4G config reads and writes use up to `0x2D` (45) payload
/// bytes per 64-byte HID frame (`2` prefix + `16` header + `45` payload = `63`
/// bytes, zero-padded to 64). Use [`prepend_hid_report_id_zero`] if an OS API
/// requires a leading `0x00` report ID byte.
pub fn encode_usb_app_config(
    header: &CustomHeader,
    payload: &[u8],
) -> Result<[u8; USB_WIRE_REPORT_SIZE], Error> {
    encode_usb_wire_report(
        USB_APP_TX_PREFIX,
        USB_APP_CONFIG_MAX_PAYLOAD,
        header,
        payload,
    )
}

/// Encode a payload-less App Mode USB HID configuration/control command as a
/// 64-byte wire frame (`[0x81, 0x04]`).
#[must_use]
pub fn encode_usb_app_config_payloadless(header: &CustomHeader) -> [u8; USB_WIRE_REPORT_SIZE] {
    encode_usb_wire_payloadless(USB_APP_TX_PREFIX, header)
}

/// Decode an App Mode USB HID report.
///
/// Accepts either a raw 64-byte wire report or a 65-byte read buffer starting
/// with a `0x00` report ID (stripped). The remaining data must start with
/// [`USB_APP_RX_PREFIX`].
pub fn decode_usb_app(report: &[u8]) -> Result<(CustomHeader, &[u8]), Error> {
    decode_usb_report(
        report,
        USB_APP_RX_PREFIX,
        "USB App report must start with 0x02 0x04",
    )
}

/// Encode a payload-less Bootloader USB HID report as a 64-byte wire frame (`[0x81, 0x05]`).
#[must_use]
pub fn encode_usb_boot_payloadless(header: &CustomHeader) -> [u8; USB_WIRE_REPORT_SIZE] {
    encode_usb_wire_payloadless(USB_BOOT_TX_REPORT_PREFIX, header)
}

/// Encode a Bootloader USB HID report as a 64-byte wire frame (`[0x81, 0x05]`,
/// up to [`USB_BOOT_MAX_PAYLOAD`] = 46 payload bytes).
pub fn encode_usb_boot(
    header: &CustomHeader,
    payload: &[u8],
) -> Result<[u8; USB_WIRE_REPORT_SIZE], Error> {
    encode_usb_wire_report(
        USB_BOOT_TX_REPORT_PREFIX,
        USB_BOOT_MAX_PAYLOAD,
        header,
        payload,
    )
}

/// Decode a Bootloader USB HID report (`[0x02, 0x05]`) with its declared
/// `chunk_len` payload slice.
///
/// Accepts either a raw 64-byte wire report or a 65-byte buffer starting with
/// a `0x00` report ID (stripped).
pub fn decode_usb_boot(report: &[u8]) -> Result<(CustomHeader, &[u8]), Error> {
    decode_usb_report(
        report,
        USB_BOOT_RX_REPORT_PREFIX,
        "USB Boot report must start with 0x02 0x05",
    )
}

/// Decode a Bootloader USB HID report (`[0x02, 0x05]`) without checking that
/// `header.chunk_len` bytes fit inside the report.
///
/// Use this for header-only acknowledgements where the firmware echoes a large
/// commit size in `chunk_len` (such as `512` at a flash page boundary) without
/// transmitting that many payload bytes.
pub fn decode_usb_boot_header(report: &[u8]) -> Result<(CustomHeader, &[u8]), Error> {
    decode_usb_report_header(
        report,
        USB_BOOT_RX_REPORT_PREFIX,
        "USB Boot report must start with 0x02 0x05",
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_header() -> CustomHeader {
        CustomHeader {
            cmd: 0x0103,
            subcmd: 0x0301,
            chunk_len: 4,
            crc16: 0x1234,
            total_len: 0x0AD0,
            offset: 0x2000,
        }
    }

    #[test]
    fn header_is_little_endian_on_the_wire() {
        let bytes = sample_header().to_bytes();
        assert_eq!(
            bytes,
            [
                0x03, 0x01, 0x01, 0x03, 0x04, 0x00, 0x34, 0x12, 0xD0, 0x0A, 0x00, 0x00, 0x00, 0x20,
                0x00, 0x00,
            ]
        );
    }

    #[test]
    fn header_roundtrip() {
        let header = sample_header();
        assert_eq!(CustomHeader::parse(&header.to_bytes()), Ok(header));
    }

    #[test]
    fn header_rejects_short_buffers() {
        assert_eq!(
            CustomHeader::parse(&[0u8; 15]),
            Err(Error::InvalidLength {
                expected: 16,
                actual: 15
            })
        );
    }

    #[test]
    fn ble_app_packet_has_prefix_and_payload() {
        let header = CustomHeader::new(0x0001, 0, 0x0AD0, 0x74).with_payload(&[0xAA, 0xBB]);
        let packet = encode_ble(PacketKind::App, &header, &[0xAA, 0xBB]).unwrap();
        assert_eq!(packet.len(), 1 + 16 + 2);
        assert_eq!(packet[0], 0x04);
        assert_eq!(&packet[1..17], &header.to_bytes());
        assert_eq!(&packet[17..], &[0xAA, 0xBB]);
    }

    #[test]
    fn ble_boot_packet_uses_0x05() {
        let header = CustomHeader::new(0x0008, 0x0067, 2, 0);
        let packet = encode_ble(PacketKind::Boot, &header, &[]).unwrap();
        assert_eq!(packet[0], 0x05);
    }

    #[test]
    fn ble_encode_rejects_chunk_len_mismatch() {
        let header = CustomHeader::new(1, 0, 0, 0).with_chunk_len(3);
        assert_eq!(
            encode_ble(PacketKind::App, &header, &[0, 0]),
            Err(Error::ChunkLenMismatch {
                declared: 3,
                actual: 2
            })
        );
    }

    #[test]
    fn ble_response_has_no_prefix() {
        let header = CustomHeader::new(0x000B, 0, 4, 0).with_payload(&[1, 2, 3, 4]);
        let mut rx = header.to_bytes().to_vec();
        rx.extend_from_slice(&[1, 2, 3, 4]);
        // Padding some stacks may append must be ignored.
        rx.extend_from_slice(&[0xFF; 8]);
        let (parsed, payload) = decode_app_response(&rx).unwrap();
        assert_eq!(parsed, header);
        assert_eq!(payload, &[1, 2, 3, 4]);
    }

    #[test]
    fn usb_report_layout() {
        let header = CustomHeader::new(0x0001, 0, 0x0AD0, 0x74).with_payload(&[0x11, 0x22]);
        let report = encode_usb_app(&header, &[0x11, 0x22]).unwrap();
        assert_eq!(report.len(), 65);
        assert_eq!(&report[0..2], &[0x81, 0x04]);
        assert_eq!(&report[2..18], &header.to_bytes());
        assert_eq!(&report[18..20], &[0x11, 0x22]);
        assert!(report[20..].iter().all(|&b| b == 0));
    }

    #[test]
    fn usb_decode_strips_report_id() {
        let header = CustomHeader::new(0x0002, 0, 2, 0).with_payload(&[0x02, 0x04]);
        let mut report = [0u8; 65];
        report[0] = 0x00;
        report[1..3].copy_from_slice(&USB_APP_RX_PREFIX);
        report[3..19].copy_from_slice(&header.to_bytes());
        report[19..21].copy_from_slice(&[0x02, 0x04]);

        let (parsed, payload) = decode_usb_app(&report).unwrap();
        assert_eq!(parsed, header);
        assert_eq!(payload, &[0x02, 0x04]);
    }

    #[test]
    fn usb_decode_rejects_wrong_prefix() {
        let report = [0u8; 64];
        assert!(matches!(
            decode_usb_app(&report),
            Err(Error::InvalidFrame(_))
        ));
    }

    #[test]
    fn usb_rejects_large_payload() {
        let header = CustomHeader::new(1, 0, 0, 0).with_chunk_len(33);
        assert_eq!(
            encode_usb_app(&header, &[0u8; 33]),
            Err(Error::PayloadTooLarge {
                max: 32,
                actual: 33
            })
        );
    }

    #[test]
    fn usb_app_config_allows_45_bytes_and_rejects_46() {
        let payload = [0x5Au8; USB_APP_CONFIG_MAX_PAYLOAD];
        let header = CustomHeader::new(0x0001, 0, 0x0AD0, 0).with_payload(&payload);
        let report = encode_usb_app_config(&header, &payload).unwrap();
        assert_eq!(report.len(), USB_WIRE_REPORT_SIZE);
        assert_eq!(&report[0..2], &[0x81, 0x04]);
        assert_eq!(&report[18..18 + 45], &payload);
        assert_eq!(report[63], 0);

        let wrapped = prepend_hid_report_id_zero(&report);
        assert_eq!(wrapped.len(), USB_REPORT_SIZE);
        assert_eq!(wrapped[0], 0x00);
        assert_eq!(&wrapped[1..], &report);

        let too_large = [0u8; USB_APP_CONFIG_MAX_PAYLOAD + 1];
        let bad_header = CustomHeader::new(0x0001, 0, 0x0AD0, 0).with_chunk_len(46);
        assert_eq!(
            encode_usb_app_config(&bad_header, &too_large),
            Err(Error::PayloadTooLarge {
                max: 45,
                actual: 46,
            })
        );
    }

    #[test]
    fn usb_boot_report_layout_allows_46_bytes_and_rejects_47() {
        assert_eq!(USB_WIRE_REPORT_SIZE, 64);
        assert_eq!(USB_BOOT_TX_REPORT_PREFIX, [0x81, 0x05]);
        assert_eq!(USB_BOOT_RX_REPORT_PREFIX, [0x02, 0x05]);
        assert_eq!(USB_BOOT_MAX_PAYLOAD, 46);
        assert_eq!(USB_APP_CONFIG_MAX_PAYLOAD, 45);

        let payload = [0xA5u8; USB_BOOT_MAX_PAYLOAD];
        let header = CustomHeader::new(0x0003, 0, 0x20C00, 0).with_payload(&payload);
        let report = encode_usb_boot(&header, &payload).unwrap();
        assert_eq!(report.len(), USB_WIRE_REPORT_SIZE);
        assert_eq!(&report[0..2], &[0x81, 0x05]);
        assert_eq!(&report[2..18], &header.to_bytes());
        assert_eq!(&report[18..64], &payload);

        let too_large = [0u8; USB_BOOT_MAX_PAYLOAD + 1];
        let bad_header = CustomHeader::new(0x0003, 0, 0x20C00, 0).with_chunk_len(47);
        assert_eq!(
            encode_usb_boot(&bad_header, &too_large),
            Err(Error::PayloadTooLarge {
                max: 46,
                actual: 47,
            })
        );
    }

    #[test]
    fn usb_boot_decode_strips_report_id_and_accepts_64_byte_report() {
        let header = CustomHeader::new(0x0000, 0x00C3, 2, 0).with_payload(&[0x74, 0x06]);
        let mut report65 = [0u8; 65];
        report65[0] = 0x00;
        report65[1..3].copy_from_slice(&USB_BOOT_RX_REPORT_PREFIX);
        report65[3..19].copy_from_slice(&header.to_bytes());
        report65[19..21].copy_from_slice(&[0x74, 0x06]);

        let (parsed, payload) = decode_usb_boot(&report65).unwrap();
        assert_eq!(parsed, header);
        assert_eq!(payload, &[0x74, 0x06]);

        let (parsed64, payload64) = decode_usb_boot(&report65[1..]).unwrap();
        assert_eq!(parsed64, header);
        assert_eq!(payload64, &[0x74, 0x06]);
    }

    #[test]
    fn usb_boot_decode_rejects_wrong_prefix_and_handles_page_ack_header() {
        let bad = [0u8; 64];
        assert!(matches!(decode_usb_boot(&bad), Err(Error::InvalidFrame(_))));

        let page_ack = CustomHeader::new(0x0000, 0x0003, 0x2200, 0x4000_0200).with_chunk_len(512);
        let mut raw = [0u8; 64];
        raw[0..2].copy_from_slice(&USB_BOOT_RX_REPORT_PREFIX);
        raw[2..18].copy_from_slice(&page_ack.to_bytes());

        // `decode_usb_boot` rejects because 512 payload bytes are not present.
        assert!(matches!(
            decode_usb_boot(&raw),
            Err(Error::InvalidLength { .. })
        ));
        // `decode_usb_boot_header` extracts the echoed page ACK header.
        let (parsed, rest) = decode_usb_boot_header(&raw).unwrap();
        assert_eq!(parsed, page_ack);
        assert_eq!(rest.len(), 64 - 18);
    }

    #[test]
    fn usb_decode_enforces_strict_prefix_length_and_max_payloads() {
        // 17 bytes or less with valid prefix must return InvalidLength.
        let mut short_valid = [0u8; 17];
        short_valid[0..2].copy_from_slice(&USB_APP_RX_PREFIX);
        assert_eq!(
            decode_usb_app(&short_valid),
            Err(Error::InvalidLength {
                expected: 18,
                actual: 17,
            })
        );
        assert_eq!(
            decode_usb_boot(&[0x02]),
            Err(Error::InvalidLength {
                expected: 18,
                actual: 1,
            })
        );

        // 12-byte raw HID input report starting with 0x03 must return InvalidFrame.
        let raw_hid_12 = [0x03, 0x0F, 0x84, 0x7D, 0, 0, 0, 0, 0, 0, 0, 0];
        assert!(matches!(
            decode_usb_app(&raw_hid_12),
            Err(Error::InvalidFrame(_))
        ));
        assert!(matches!(
            decode_usb_boot(&raw_hid_12),
            Err(Error::InvalidFrame(_))
        ));

        // 65-byte buffer with non-zero report ID must be rejected as InvalidFrame.
        let mut bad_report_id = [0u8; 65];
        bad_report_id[0] = 0x01;
        bad_report_id[1..3].copy_from_slice(&USB_BOOT_RX_REPORT_PREFIX);
        assert!(matches!(
            decode_usb_boot(&bad_report_id),
            Err(Error::InvalidFrame(_))
        ));
        bad_report_id[1..3].copy_from_slice(&USB_APP_RX_PREFIX);
        assert!(matches!(
            decode_usb_app(&bad_report_id),
            Err(Error::InvalidFrame(_))
        ));

        // 45-byte App RX payload and 46-byte Boot RX payload decode cleanly.
        let app_pay = [0x12u8; USB_APP_CONFIG_MAX_PAYLOAD];
        let app_hdr = CustomHeader::new(0x0004, 0x0002, 0x0AD0, 0).with_payload(&app_pay);
        let mut app_wire = [0u8; 64];
        app_wire[0..2].copy_from_slice(&USB_APP_RX_PREFIX);
        app_wire[2..18].copy_from_slice(&app_hdr.to_bytes());
        app_wire[18..63].copy_from_slice(&app_pay);
        let (decoded_hdr, decoded_pay) = decode_usb_app(&app_wire).unwrap();
        assert_eq!(decoded_hdr, app_hdr);
        assert_eq!(decoded_pay, &app_pay);

        let boot_pay = [0x34u8; USB_BOOT_MAX_PAYLOAD];
        let boot_hdr = CustomHeader::new(0x0000, 0x0003, 0x20C00, 0).with_payload(&boot_pay);
        let mut boot_wire = [0u8; 64];
        boot_wire[0..2].copy_from_slice(&USB_BOOT_RX_REPORT_PREFIX);
        boot_wire[2..18].copy_from_slice(&boot_hdr.to_bytes());
        boot_wire[18..64].copy_from_slice(&boot_pay);
        let (decoded_bhdr, decoded_bpay) = decode_usb_boot(&boot_wire).unwrap();
        assert_eq!(decoded_bhdr, boot_hdr);
        assert_eq!(decoded_bpay, &boot_pay);
    }
}
