import type { SVGProps } from "react";

import { cn } from "../lib/cn";

const iconProps = {
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

export function ChevronDownIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg {...iconProps} width={16} height={16} className={cn("size-4", className)} {...props}>
      <path d="M4 6l4 4 4-4" />
    </svg>
  );
}

export function CloseIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg {...iconProps} width={16} height={16} className={cn("size-4", className)} {...props}>
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  );
}

export function CheckIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg {...iconProps} width={16} height={16} className={cn("size-4", className)} {...props}>
      <path d="M3 8.5l3.2 3L13 4.5" />
    </svg>
  );
}

export function BrandRing({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg {...iconProps} width={16} height={16} className={cn("size-4", className)} {...props}>
      <circle cx="8" cy="8" r="6" />
    </svg>
  );
}

export function BluetoothIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg {...iconProps} width={16} height={16} className={cn("size-4", className)} {...props}>
      <path d="M4.5 4.5l7 7-3.5 3.5V1l3.5 3.5-7 7" />
    </svg>
  );
}

export function UsbIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg {...iconProps} width={16} height={16} className={cn("size-4", className)} {...props}>
      <path d="M8 2v10M6 4l2-2 2 2M8 9l3.5-2V5M8 10.5L4.5 8.5V7.5" />
      <circle cx="8" cy="13.5" r="1.2" />
    </svg>
  );
}

export function PencilIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg {...iconProps} width={16} height={16} className={cn("size-4", className)} {...props}>
      <path d="M11 2.5l2.5 2.5L5 13.5H2.5V11L11 2.5Z" />
    </svg>
  );
}

export function CopyIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg {...iconProps} width={16} height={16} className={cn("size-4", className)} {...props}>
      <rect x="6" y="6" width="7.5" height="7.5" rx="1.5" />
      <path d="M3.5 10H3a1.5 1.5 0 0 1-1.5-1.5V3A1.5 1.5 0 0 1 3 1.5h5.5A1.5 1.5 0 0 1 10 3v.5" />
    </svg>
  );
}

export function TrashIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg {...iconProps} width={16} height={16} className={cn("size-4", className)} {...props}>
      <path d="M2.5 4.5h11M5.5 4.5V3h5v1.5M4 4.5l.8 9h6.4l.8-9" />
    </svg>
  );
}

export function ResetIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg {...iconProps} width={16} height={16} className={cn("size-4", className)} {...props}>
      <path d="M2.5 8a5.5 5.5 0 1 0 1.8-4.1L2.5 5.5M2.5 2.5v3h3" />
    </svg>
  );
}

export function PlusIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg {...iconProps} width={16} height={16} className={cn("size-4", className)} {...props}>
      <path d="M8 3.5v9M3.5 8h9" />
    </svg>
  );
}

export function MinusIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg {...iconProps} width={16} height={16} className={cn("size-4", className)} {...props}>
      <path d="M3.5 8h9" />
    </svg>
  );
}

export function DiagramIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg {...iconProps} width={16} height={16} className={cn("size-4", className)} {...props}>
      <rect x="3" y="4" width="10" height="8" rx="2.5" />
      <path d="M1 8h2M13 8h2M6 8h1.5M9 8h1.5" />
    </svg>
  );
}

export function ListIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg {...iconProps} width={16} height={16} className={cn("size-4", className)} {...props}>
      <path d="M3 4.5h10M3 8h10M3 11.5h10" />
    </svg>
  );
}

export function Spinner({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      width={16}
      height={16}
      className={cn("size-4 animate-spin motion-reduce:animate-none", className)}
      {...props}
    >
      <circle
        cx="8"
        cy="8"
        r="6"
        stroke="currentColor"
        strokeOpacity={0.25}
        strokeWidth={1.5}
      />
      <path
        d="M8 2a6 6 0 0 1 6 6"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
      />
    </svg>
  );
}
