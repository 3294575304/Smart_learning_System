import { redirect } from "next/navigation";

export default function NewPartnerSchoolPage() {
  redirect("/super-admin/schools?create=school");
}
