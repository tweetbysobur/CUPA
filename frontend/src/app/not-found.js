import { ErrorLink, ErrorScreen } from "@/components/errors/error-screen";

export const metadata = { title: "Page not found · CUPA" };

export default function NotFound() {
  return (
    <ErrorScreen page title="Page not found" actions={<ErrorLink href="/" primary>Go home</ErrorLink>}>
      This page doesn&rsquo;t exist or has moved. Check the address, or start again from the home page.
    </ErrorScreen>
  );
}
