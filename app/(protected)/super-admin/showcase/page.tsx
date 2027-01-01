import { ApplicationShowcase } from "@/components/super-admin/showcase/application-showcase";
import { getApplicationShowcase } from "@/services/super-admin/showcase";

export default async function ShowcasePage({
  searchParams,
}: {
  searchParams: Promise<{ region?: string }>;
}) {
  const data = await getApplicationShowcase();
  return (
    <ApplicationShowcase
      data={data}
      initialRegion={(await searchParams).region}
    />
  );
}
