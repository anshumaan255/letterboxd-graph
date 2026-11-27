// The outer HTML shell that wraps every page in the app.
// Next.js requires one layout at the root of the app/ folder.

export const metadata = { title: "Letterboxd Graph" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: "#14181c", color: "#ddd", fontFamily: "sans-serif" }}>
        {children}
      </body>
    </html>
  );
}
