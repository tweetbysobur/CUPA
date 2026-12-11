"use client";

import { useEffect } from "react";
import { ErrorButton, ErrorLink, ErrorScreen } from "@/components/errors/error-screen";

// Catches a crash in any page outside the app shell (landing, docs, sign-in, legal).
export default function Error({ error, retry, reset }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <ErrorScreen
      page
      title="Something went wrong"
      reference={error?.digest}
      actions={
        <>
          <ErrorButton primary onClick={() => (retry ?? reset)()}>Try again</ErrorButton>
          <ErrorLink href="/">Go home</ErrorLink>
        </>
      }
    >
      This page could not load. Try again, or go back to the home page.
    </ErrorScreen>
  );
}
