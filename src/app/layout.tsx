import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Customer Experience Hub",
  description: "Gestão de experiência e sucesso do cliente",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
