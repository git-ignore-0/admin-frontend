"use client";

import { Group, Stack, Text } from "@mantine/core";
import type { ReactNode } from "react";

import { ProductThumbnail } from "@/components/product-thumbnail";
import type { MediaAsset } from "@/lib/types";

/** Shared product identity; callers supply SKU, status and validation details. */
export function ProductIdentity({
  name,
  image,
  children,
}: {
  name: string;
  image?: MediaAsset | null;
  children?: ReactNode;
}) {
  return (
    <Group gap="sm" wrap="nowrap" miw={0}>
      <ProductThumbnail image={image} />
      <Stack gap={4} miw={0} style={{ overflowWrap: "anywhere" }}>
        <Text fw={600}>{name}</Text>
        {children}
      </Stack>
    </Group>
  );
}
