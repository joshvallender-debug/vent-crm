// The placeholder that the preview shows while the app builds. Replace this file with the app's real home page, or route `/` to another page.
export default function HomePage() {
  return (
    <main className="bg-background flex min-h-screen items-center justify-center">
      <div role="status" className="text-muted-foreground flex items-center gap-3 text-sm">
        <span aria-hidden className="bg-primary size-2 rounded-full motion-safe:animate-pulse" />
        Your app is taking shape
      </div>
    </main>
  );
}
