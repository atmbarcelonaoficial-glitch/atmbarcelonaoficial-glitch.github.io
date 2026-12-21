import type { Metadata } from "next";
import Emma from "../emma";

export const metadata: Metadata = {
  title: "Privacitat i condicions d’ús — Emma",
};

export default function PrivacyPage() {
  return <Emma initialPrivacy />;
}
