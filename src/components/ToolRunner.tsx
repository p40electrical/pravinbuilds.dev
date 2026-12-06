import type { ComponentType } from "react";

const toolComponents = import.meta.glob<{ default: ComponentType }>("../tools/*/Tool.tsx", {
  eager: true,
});

export function ToolRunner({ slug }: { slug: string }) {
  const ToolComponent = toolComponents[`../tools/${slug}/Tool.tsx`]?.default;
  if (!ToolComponent) {
    return <p className="text-sm text-danger">Tool component missing.</p>;
  }
  return <ToolComponent />;
}
