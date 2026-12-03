export function FieldRequirement({ optional = false }: { optional?: boolean }) {
  if (optional)
    return (
      <span className="text-muted-foreground ms-1 text-xs font-normal">
        （选填）
      </span>
    );

  return (
    <>
      <span
        aria-hidden="true"
        data-required-mark=""
        className="text-destructive ms-1 font-semibold"
        title="必填"
      >
        *
      </span>
      <span className="sr-only">（必填）</span>
    </>
  );
}
