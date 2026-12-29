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
      <Header />
      <main className="storefront-main">
        <RouteErrorBoundary>{children}</RouteErrorBoundary>
      </main>
      <Footer />
    </>
  );
}
