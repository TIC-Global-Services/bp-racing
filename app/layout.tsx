import type { Metadata } from "next";
import { Epilogue } from "next/font/google";
import "./globals.css";

const epilogue = Epilogue({
  variable: "--font-epilogue",
  subsets: ["latin"],
  style: ["normal", "italic"],
});

export const metadata: Metadata = {
  title: "Bala Prasath | BP Racing",
  description: "Bala Prasath drives for BP Racing. Season record, calendar and sponsorship.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={epilogue.variable}>
      <body>{children}</body>
    </html>
  );
}
