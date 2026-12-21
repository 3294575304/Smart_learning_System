/** 同一分类可被改名或重新使用，因此还要比对真实开课名称。 */
export function isMatchingCourseSource(
  source: { status: string; name: string },
  targetName: string,
) {
  const key = (name: string) =>
    name.normalize("NFKC").trim().replace(/\s+/g, "").toLowerCase();
  return (
    source.status === "ACTIVE" &&
    Boolean(key(targetName)) &&
    key(source.name) === key(targetName)
  );
}
