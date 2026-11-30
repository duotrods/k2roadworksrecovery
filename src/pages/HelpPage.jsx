import { useAuth } from "../hooks/useAuth";
import StaffSidebarLayout from "../components/layout/StaffSidebarLayout";
import ClientSidebarLayout from "../components/layout/ClientSidebarLayout";
import AdminSidebarLayout from "../components/layout/AdminSidebarLayout";
import ComingSoon from "../components/common/ComingSoon";

const layouts = {
  admin: AdminSidebarLayout,
  staff: StaffSidebarLayout,
  client: ClientSidebarLayout,
};

const roleBasePaths = {
  admin: "/dashboard/admin",
  staff: "/dashboard/staff",
  client: "/dashboard/client",
};

const HelpPage = () => {
  const { userProfile } = useAuth();
  const role = userProfile?.role || "staff";
  const Layout = layouts[role] || StaffSidebarLayout;
  const basePath = roleBasePaths[role] || "/dashboard/staff";

  return (
    <Layout basePath={basePath}>
      <ComingSoon />
    </Layout>
  );
};

export default HelpPage;
