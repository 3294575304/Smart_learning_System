import { StudentHomeBack } from "@/components/dashboard/student-home-back";
import { readHomeReturn } from "@/services/student-experience/home-navigation";
import { NotificationCenter } from "@/components/notifications/notification-center";
import { requireAuthenticatedPageUser } from "@/services/auth/page-authorization";
import { notificationListQuerySchema } from "@/services/notifications/schemas";
import { getUserNotifications } from "@/services/notifications/service";

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string | string[] }>;
}) {
  const user = await requireAuthenticatedPageUser();
  const home =
    user.role === "STUDENT"
      ? readHomeReturn((await searchParams).returnTo)
      : undefined;
  const result = await getUserNotifications(
    user.id,
    notificationListQuerySchema.parse({}),
  );
  return (
    <NotificationCenter
      homeAction={
        user.role === "STUDENT" ? (
          <StudentHomeBack returnTo={home} />
        ) : undefined
      }
      initialResult={result}
      allowRemoval={user.role === "TEACHER" || user.role === "STUDENT"}
    />
  );
}
