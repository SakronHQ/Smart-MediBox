import type { Metadata } from "next";
import "@fontsource-variable/dm-sans";
import "./globals.css";
import { Workspace } from "../components/workspace";
export const metadata: Metadata = {title:"Medibox · Medicine planner", description:"Your daily medicine schedule in Dhaka time."};
export default function Layout({children}:{children:React.ReactNode}) {
  return <html lang="en"><body><Workspace>{children}</Workspace></body></html>;
}
