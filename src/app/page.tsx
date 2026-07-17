import { Header } from "@/components/header";
import { requireUser } from "@/lib/auth";
import { listRooms } from "@/lib/room-service";
import { HomeClient } from "./home-client";

export default async function HomePage() {
  const user = await requireUser();
  const initialRooms = await listRooms(user);
  return <main className="shell"><Header user={user}/><HomeClient initialRooms={initialRooms}/></main>;
}
