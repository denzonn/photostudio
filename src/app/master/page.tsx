import EventMaster from "@/features/master/event-master";

export default function MasterEventPage() {
  return (
    <>
      <h1 className="setup-title">Event.</h1>
      <p className="setup-intro">Buat event, pilih templatenya, lalu bagikan link galeri ke tamu.</p>
      <EventMaster />
    </>
  );
}
