"use client";

import { useEffect } from "react";
import { ErrorButton, ErrorLink, ErrorScreen } from "@/components/errors/error-screen";

// Catches a crash in a signed-in page. The sidebar stays, so the rest of CUPA is one click away.
export default function AppError({ error, retry, reset }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <ErrorScreen
      title="Something went wrong"
      reference={error?.digest}
      actions={
        <>
          <ErrorButton primary onClick={() => (retry ?? reset)()}>Try again</ErrorButton>
          <ErrorLink href="/">Go to Overview</ErrorLink>
        </>
      }
    >
      This page could not load. Try again, or pick another page from the menu.
    </ErrorScreen>
  );
}
