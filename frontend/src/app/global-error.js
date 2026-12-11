"use client";

import { Geist, Inter } from "next/font/google";
import { useEffect } from "react";
import { ErrorButton, ErrorScreen } from "@/components/errors/error-screen";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

// Last resort when the root layout itself fails. It replaces the whole document, so it brings its
// own html, body, fonts and styles. A plain link is used for home, because the app may not be running.
export default function GlobalError({ error, retry, reset }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <html lang="en" className={`${inter.variable} ${geistSans.variable} h-full antialiased`}>
      <body className="min-h-full">
        <title>Something went wrong · CUPA</title>
        <ErrorScreen
          page
          title="Something went wrong"
          reference={error?.digest}
          actions={
            <>
              <ErrorButton primary onClick={() => (retry ?? reset)()}>Try again</ErrorButton>
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- the router may be down here */}
              <a href="/" className="inline-flex min-h-9 items-center rounded-md border border-border bg-surface-2 px-3 text-sm text-fg hover:bg-surface-3">Go home</a>
            </>
          }
        >
          CUPA could not load. Try again, or go back to the home page.
        </ErrorScreen>
      </body>
    </html>
  );
}
