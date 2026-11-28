import { redirect } from "next/navigation";

export default function Home() {
  redirect("/dashboard"); // proxy.ts sends signed-out visitors to /login
}
