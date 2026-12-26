import Link from "next/link";

export default function HomePage() {
  return (
    <main className="narrow home">
      <h1>Twiggy Genie</h1>
      <p>Say what you feel like eating. Genie finds it in your city, checks every dish against your diet, allergies and budget, and only orders after you say yes.</p>
      <div className="row">
        <Link className="button primary" href="/signup">
          Get started
        </Link>
        <Link className="button" href="/login">
          Log in
        </Link>
      </div>
    </main>
  );
}
