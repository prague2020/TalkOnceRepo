import { QueryClient, QueryFunction } from "@tanstack/react-query";
import { getCurrentUserId } from "./anonymousUser";

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    const text = (await res.text()) || res.statusText;
    throw new Error(`${res.status}: ${text}`);
  }
}

export async function apiRequest<T = any>(
  method: string,
  url: string,
  data?: unknown | undefined,
  extraHeaders?: Record<string, string>,
): Promise<T> {
  const userId = getCurrentUserId();
  
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: {
        ...(data ? { "Content-Type": "application/json" } : {}),
        ...(userId ? { "x-user-id": userId } : {}),
        ...(extraHeaders || {}),
      },
      body: data ? JSON.stringify(data) : undefined,
      credentials: "include",
    });
  } catch (networkError: any) {
    const msg = networkError?.message || "";
    if (msg.includes("Failed to fetch") || msg.includes("NetworkError") || msg.includes("Load failed") || msg.includes("Type error")) {
      throw new Error("Network error: Could not reach the server. This may be a cross-origin (CORS) issue or a connectivity problem. Check your internet connection and try again.");
    }
    throw new Error(`Network error: ${msg}`);
  }

  await throwIfResNotOk(res);
  return res.json();
}

type UnauthorizedBehavior = "returnNull" | "throw";
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey }) => {
    const userId = getCurrentUserId();
    
    const res = await fetch(queryKey.join("/") as string, {
      credentials: "include",
      headers: userId ? { "x-user-id": userId } : {},
    });

    if (unauthorizedBehavior === "returnNull" && res.status === 401) {
      return null;
    }

    await throwIfResNotOk(res);
    return await res.json();
  };

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      refetchInterval: false,
      refetchOnWindowFocus: false,
      staleTime: Infinity,
      retry: false,
    },
    mutations: {
      retry: false,
    },
  },
});
