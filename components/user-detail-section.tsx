import { Paper, Stack, Title } from "@mantine/core";
import type { ReactNode } from "react";

/** One titled block of the user detail page. */
export function UserDetailSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Paper component="section" p="md">
      <Stack gap="sm">
        <Title order={2} size="md" fw={600}>
          {title}
        </Title>
        {children}
      </Stack>
    </Paper>
  );
}
