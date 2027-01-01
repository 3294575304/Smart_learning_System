import { ApplicationShowcase } from "@/components/super-admin/showcase/application-showcase";
import { getApplicationShowcase } from "@/services/super-admin/showcase";

export default async function ShowcasePage({
  searchParams,
}: {
  searchParams: Promise<{ region?: string; from?: string }>;
}) {
  const data = await getApplicationShowcase();
  const { region, from } = await searchParams;
  return (
    <ApplicationShowcase
      data={data}
      initialRegion={region}
      from={from === "workbench" || from === "usage" ? from : undefined}
    />
  );
}
