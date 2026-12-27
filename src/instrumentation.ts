import { environmentProblems } from "@/lib/env";

export function register(): void {
  const problems = environmentProblems();
  if (problems.length > 0) {
    console.error(`Invalid environment variables: ${problems.join(", ")}. Fix them in the deployment settings.`);
  }
}
