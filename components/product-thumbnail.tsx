"use client";

import { Image } from "@mantine/core";
import NextImage from "next/image";

import { mediaUrlForWidth } from "@/lib/media";
import type { MediaAsset } from "@/lib/types";

export function ProductThumbnail({ image }: { image?: MediaAsset | null }) {
  if (!image) return null;
  return (
    <Image
      component={NextImage}
      alt=""
      src={mediaUrlForWidth(image, 96)}
      width={48}
      height={48}
      w={48}
      h={48}
      radius="md"
      flex="0 0 auto"
      unoptimized
    />
  );
}
