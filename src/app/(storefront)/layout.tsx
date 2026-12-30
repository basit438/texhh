import Header from "@/components/storefront/Header";
import Footer from "@/components/storefront/Footer";
import RouteErrorBoundary from "@/components/ui/RouteErrorBoundary";

export default function StorefrontLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <a href="#storefront" className="skip-link">Skip to content</a>
      <Header />
      <main className="storefront-main" id="storefront" tabIndex={-1}>
        <RouteErrorBoundary>{children}</RouteErrorBoundary>
      </main>
      <Footer />
    </>
  );
}
