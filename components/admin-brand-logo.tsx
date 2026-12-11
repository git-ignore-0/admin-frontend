import Image from "next/image";

export function AdminBrandLogo({
  compact = false,
  decorative = false,
}: {
  compact?: boolean;
  decorative?: boolean;
}) {
  return (
    <Image
      src={compact ? "/images/logo-mark.png" : "/images/logo-horizontal.png"}
      alt={decorative ? "" : "Natural Farming Vietnam"}
      width={compact ? 30 : 151}
      height={compact ? 34 : 40}
      unoptimized
      style={{ display: "block", objectFit: "contain", flexShrink: 0 }}
    />
  );
}
