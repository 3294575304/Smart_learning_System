import { redirect } from "next/navigation";

export default async function NewSchoolAdminPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { schoolId } = await searchParams;
  const params = new URLSearchParams({ create: "admin" });
  if (typeof schoolId === "string") params.set("schoolId", schoolId);
  redirect("/super-admin/schools?" + params);
}
