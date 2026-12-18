import Link from "next/link";

export default function SupportPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold">Support</h1>
      <p className="mt-3 text-neutral-600">
        BoothForm is free forever. There is no paid tier and no payment processing: sellers
        collect payment themselves using the instructions on their forms.
      </p>

      <section className="mt-10">
        <h2 className="text-xl font-semibold">Getting started</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-neutral-700">
          <li>Create an account and open your dashboard.</li>
          <li>Click New form. Add products, then arrange the blocks: header, products, customer info, payment instructions, and anything else you need.</li>
          <li>Save and publish, then share your link: /f/your-slug. Post it in your group, channel, or chats.</li>
          <li>Orders land under Orders in your dashboard. You get an email (and a Telegram ping, if connected) on every order, and buyers get a confirmation email when they order with an email address.</li>
        </ol>
      </section>

      <section className="mt-10">
        <h2 className="text-xl font-semibold">Common questions</h2>
        <dl className="mt-3 space-y-4 text-neutral-700">
          <div>
            <dt className="font-medium">How do buyers pay?</dt>
            <dd>However you tell them to. Put your Venmo, Zelle, Cash App, or crypto details in the Payment instructions block, and turn on the Payment proof block to have buyers upload a screenshot of their payment with the order.</dd>
          </div>
          <div>
            <dt className="font-medium">Can I run several group buys at once?</dt>
            <dd>Yes. Create one form per buy, duplicate a form to reuse a setup, and share forms with collaborators when someone helps you run a buy.</dd>
          </div>
          <div>
            <dt className="font-medium">How do discounts work?</dt>
            <dd>Coupons are codes buyers enter. Promotions apply automatically: percent off a product, buy X get Y, and bundle pricing. Sale prices and bulk tiers live on each product.</dd>
          </div>
          <div>
            <dt className="font-medium">Can my tools or AI agent manage my forms?</dt>
            <dd>Yes. Generate an API key in Settings and use the <Link href="/developers" className="underline">developer API</Link>.</dd>
          </div>
          <div>
            <dt className="font-medium">Someone is misusing a form. What can I do?</dt>
            <dd>Every public form has a Report this form link at the bottom. Reports go to the form owner and the platform operator.</dd>
          </div>
          <div>
            <dt className="font-medium">I forgot my password.</dt>
            <dd>Use the <Link href="/forgot-password" className="underline">password reset</Link> page, or add a passkey in Settings so you can sign in with Face ID or Touch ID next time.</dd>
          </div>
        </dl>
      </section>

      <section className="mt-10">
        <h2 className="text-xl font-semibold">Still stuck?</h2>
        <p className="mt-3 text-neutral-700">
          Reach the operator of this BoothForm instance through the contact they publish on
          their main site. When you write, include your form link and the order ID if your
          question is about a specific order.
        </p>
      </section>
    </main>
  );
}
