import AdminsMaster from "@/features/master/admins-master";

export default function MasterAdminPage() {
  return (
    <>
      <h1 className="setup-title">Admin photobooth.</h1>
      <p className="setup-intro">Buat akun untuk tiap admin photobooth. Mereka masuk /master dengan PIN-nya sendiri.</p>
      <AdminsMaster />
    </>
  );
}
