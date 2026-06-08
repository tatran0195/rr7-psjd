import {
    isRouteErrorResponse,
    Links,
    Meta,
    Outlet,
    Scripts,
    ScrollRestoration,
} from "react-router";

import type { Route } from "./+types/root";
import { appStyles } from "./lib/styles";

export function links() {
    return [];
}

export function Layout({ children }: { children: React.ReactNode }) {
    return (
        <html lang="en">
            <head>
                <meta charSet="utf-8" />
                <meta
                    name="viewport"
                    content="width=device-width, initial-scale=1"
                />
                <title>Fumadocs · SQLite + React Router v7</title>
                <Meta />
                <Links />
                <style dangerouslySetInnerHTML={{ __html: appStyles }} />
            </head>
            <body>
                {children}
                <ScrollRestoration />
                <Scripts />
            </body>
        </html>
    );
}

export default function App() {
    return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
    let message = "Oops!";
    let details = "An unexpected error occurred.";
    if (isRouteErrorResponse(error)) {
        message = `${error.status}`;
        details = error.statusText || details;
    } else if (error instanceof Error) {
        details = error.message;
    }
    return (
        <main style={{ padding: 40 }}>
            <h1>{message}</h1>
            <p>{details}</p>
        </main>
    );
}
