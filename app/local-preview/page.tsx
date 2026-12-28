import { notFound } from "next/navigation";
import { LocalPreview } from "@/components/accreditation/local-preview";
export const dynamic = "force-dynamic";
export default function Page() {
  if (
    process.env.LOCAL_ACCREDITATION_PREVIEW !== "1" ||
    process.env.NODE_ENV === "production"
  )
    notFound();
  return <LocalPreview />;
}
