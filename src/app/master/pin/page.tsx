import PinMaster from "@/features/master/pin-master";

export default function MasterPinPage() {
  return (
    <>
      <h1 className="setup-title">PIN.</h1>
      <p className="setup-intro">PIN kiosk menentukan event siapa yang muncul di /setup.</p>
      <PinMaster />
    </>
  );
}
