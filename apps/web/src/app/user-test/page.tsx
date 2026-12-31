import type { Metadata } from "next";
import { UserTest } from "@/features/user-test/user-test";

export const metadata: Metadata = {
  title: "User test",
  description: "A short, anonymous usability test of TEI in English and Kiswahili.",
};

export default function Page() {
  return <UserTest />;
}
