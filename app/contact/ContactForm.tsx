"use client";

import { useState } from "react";
import { translations, type Lang } from "@/lib/translations";

type Status = "idle" | "sending" | "success" | "error";

const TOPICS = [
  { value: "general", key: "topicGeneral" },
  { value: "bug", key: "topicBug" },
  { value: "privacy", key: "topicPrivacy" },
  { value: "partnership", key: "topicPartnership" },
] as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function ContactForm({ lang }: { lang: Lang }) {
  const t = translations.contact;
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const name = String(data.get("name") ?? "").trim();
    const email = String(data.get("email") ?? "").trim();
    const topic = String(data.get("topic") ?? "general");
    const message = String(data.get("message") ?? "").trim();

    if (!name || !email || !message) {
      setStatus("error");
      setError(t.formRequired[lang]);
      return;
    }
    if (!EMAIL_RE.test(email)) {
      setStatus("error");
      setError(t.formInvalidEmail[lang]);
      return;
    }

    setStatus("sending");
    setError("");

    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, topic, message }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) throw new Error("send_failed");
      form.reset();
      setStatus("success");
    } catch {
      setStatus("error");
      setError(t.formError[lang]);
    }
  }

  const sending = status === "sending";

  return (
    <form className="form" onSubmit={handleSubmit} noValidate>
      {status === "success" && (
        <p className="success-banner" role="status">
          {t.formSuccess[lang]}
        </p>
      )}
      {status === "error" && error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}

      <div className="field">
        <label className="field-label" htmlFor="contact-name">
          {t.formName[lang]}
        </label>
        <input
          id="contact-name"
          name="name"
          type="text"
          className="text-input"
          placeholder={t.formNamePlaceholder[lang]}
          autoComplete="name"
          maxLength={100}
          required
          disabled={sending}
        />
      </div>

      <div className="field">
        <label className="field-label" htmlFor="contact-email">
          {t.formEmail[lang]}
        </label>
        <input
          id="contact-email"
          name="email"
          type="email"
          className="text-input"
          placeholder={t.formEmailPlaceholder[lang]}
          autoComplete="email"
          maxLength={200}
          required
          disabled={sending}
        />
      </div>

      <div className="field">
        <label className="field-label" htmlFor="contact-topic">
          {t.formTopic[lang]}
        </label>
        <select
          id="contact-topic"
          name="topic"
          className="text-input"
          defaultValue="general"
          disabled={sending}
        >
          {TOPICS.map((topic) => (
            <option key={topic.value} value={topic.value}>
              {t[topic.key][lang]}
            </option>
          ))}
        </select>
      </div>

      <div className="field">
        <label className="field-label" htmlFor="contact-message">
          {t.formMessage[lang]}
        </label>
        <textarea
          id="contact-message"
          name="message"
          className="text-input text-area"
          placeholder={t.formMessagePlaceholder[lang]}
          rows={6}
          maxLength={5000}
          required
          disabled={sending}
        />
      </div>

      <button type="submit" className="cta-button" disabled={sending}>
        {sending ? t.formSending[lang] : t.formSend[lang]}
      </button>

      <p
        style={{
          margin: 0,
          fontSize: "0.75rem",
          lineHeight: 1.5,
          color: "#6B7280",
          textAlign: "center",
        }}
      >
        {t.formPrivacyNote[lang]}
      </p>
    </form>
  );
}
