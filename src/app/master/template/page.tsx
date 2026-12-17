import TemplateMaster from "@/features/master/template-master";

export default function MasterTemplatePage() {
  return (
    <>
      <h1 className="setup-title">Template.</h1>
      <p className="setup-intro">Upload frame PNG transparan, lalu atur posisi foto.</p>
      <TemplateMaster />
    </>
  );
}
