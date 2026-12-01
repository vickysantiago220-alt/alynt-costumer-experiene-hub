import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "ALYNT — Customer Intelligence Platform",
    template: "%s | ALYNT",
  },
  description:
    "Conecte experiência do cliente, Customer Success, conversão e performance em um único ecossistema de inteligência.",
  icons: {
    icon: "/brand/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
