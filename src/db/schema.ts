import { boolean, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const planInterest = pgEnum("plan_interest", ["essential", "growth", "signature"]);

/** client : espace abonnements · sales : apporteur d'affaires, n'a accès qu'à l'Academy (jamais de client Stripe). */
export const userRole = pgEnum("user_role", ["client", "sales"]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Toujours stocké en minuscules. */
  email: text("email").notNull().unique(),
  name: text("name"),
  businessName: text("business_name"),
  instagramHandle: text("instagram_handle"),
  planInterest: planInterest("plan_interest"),
  role: userRole("role").notNull().default("client"),
  /** Null pour les comptes créés via Google. */
  passwordHash: text("password_hash"),
  stripeCustomerId: text("stripe_customer_id"),
  /** Token client `cbk_` de l'API Centurie (secret, serveur uniquement). */
  centurieToken: text("centurie_token"),
  /** Client Stripe pour lequel `centurieToken` a été émis : s'il diffère de `stripeCustomerId`, on le régénère. */
  centurieTokenCustomerId: text("centurie_token_customer_id"),
  termsAcceptedAt: timestamp("terms_accepted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

/**
 * Abonnements retirés du dashboard par l'admin. Stripe ne permet pas de supprimer un abonnement résilié :
 * on le masque ici, sans rien toucher dans Stripe (réversible en supprimant la ligne).
 */
export const hiddenSubscriptions = pgTable("hidden_subscriptions", {
  subId: text("sub_id").primaryKey(),
  hiddenBy: text("hidden_by").notNull(),
  hiddenAt: timestamp("hidden_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------- Academy (apporteurs d'affaires) ----------

/**
 * Invitations créées par l'admin. Le lien contient un jeton secret ; seul son hash SHA-256 est stocké.
 * C'est la possession du lien qui prouve l'identité (l'inscription par formulaire ne vérifie pas l'email).
 */
export const salesInvites = pgTable("sales_invites", {
  id: uuid("id").primaryKey().defaultRandom(),
  tokenHash: text("token_hash").notNull().unique(),
  email: text("email").notNull(),
  name: text("name"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

/** Modules du cours terminés par un apporteur. */
export const academyProgress = pgTable(
  "academy_progress",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    module: text("module").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.module] })],
);

/** Tentatives d'examen : questions tirées au début, réponses et note à la remise (corrigées côté serveur). */
export const examAttempts = pgTable("exam_attempts", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  questionIds: jsonb("question_ids").$type<string[]>().notNull(),
  answers: jsonb("answers").$type<Record<string, string>>(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  score: integer("score"),
  total: integer("total"),
  criticalFailed: boolean("critical_failed"),
  passed: boolean("passed"),
});

/** Accréditations délivrées après un examen réussi (valables 12 mois, révocables par l'admin). */
export const accreditations = pgTable("accreditations", {
  id: uuid("id").primaryKey().defaultRandom(),
  certificateNumber: text("certificate_number").notNull().unique(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  attemptId: uuid("attempt_id").references(() => examAttempts.id, { onDelete: "set null" }),
  issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

/**
 * Liens de paiement Stripe personnels d'un apporteur (un par offre). Chaque abonnement payé par ce lien
 * porte `sales_rep_id` dans ses métadonnées Stripe : c'est ce qui rattache le client et les commissions.
 * Désactivés dans Stripe quand l'accréditation n'est plus valable.
 */
export const salesPaymentLinks = pgTable(
  "sales_payment_links",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    plan: planInterest("plan").notNull(),
    stripeLinkId: text("stripe_link_id").notNull(),
    url: text("url").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.plan] })],
);

// ---------- Accès client ----------

/**
 * Liens personnels pour définir son mot de passe (compte client créé par l'admin, ou mot de passe oublié).
 * Jeton secret dans le lien ; seul son hash SHA-256 est stocké. Usage unique, durée limitée.
 */
export const accessLinks = pgTable("access_links", {
  id: uuid("id").primaryKey().defaultRandom(),
  tokenHash: text("token_hash").notNull().unique(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
});

/** Échecs de connexion par email : au-delà d'un seuil sur une fenêtre courte, la connexion est bloquée un moment. */
export const loginFailures = pgTable("login_failures", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Questionnaire de démarrage d'un abonnement (un par compte Instagram) : de quoi préparer le ciblage. */
export type BriefAnswers = {
  sector: string;
  location: string;
  idealCustomer: string;
  competitors: string[];
  website: string;
  goal: string;
  notes: string;
};

export const onboardingBriefs = pgTable("onboarding_briefs", {
  subId: text("sub_id").primaryKey(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  answers: jsonb("answers").$type<BriefAnswers>().notNull(),
  submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

// ---------- Prospection ----------

/** Contenu figé d'une page « review » envoyée à un prospect (données Instagram publiques au jour de l'envoi). */
export type ProspectReviewData = {
  username: string;
  business: string;
  city: string | null;
  sector: "boutique" | "medspa" | "restaurant" | "realestate" | "fitness";
  category: string | null;
  followers: number;
  posts: number;
  /** Comptes plus gros du même métier, autour du prospect : les audiences qu'on viserait en premier. */
  audiences: { username: string; name: string; followers: number; city: string | null; distanceKm: number | null }[];
  preparedAt: string;
};

/**
 * Pages « review » personnalisées de la prospection par email (/review/{code}).
 * Pas d'email ni de donnée personnelle ici : le lien code → prospect reste dans l'outil d'envoi.
 * Une visite n'est comptée qu'après quelques secondes de lecture réelle (les antivirus d'email ouvrent les liens).
 */
export const prospectReviews = pgTable("prospect_reviews", {
  code: text("code").primaryKey(),
  data: jsonb("data").$type<ProspectReviewData>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  firstViewedAt: timestamp("first_viewed_at", { withTimezone: true }),
  lastViewedAt: timestamp("last_viewed_at", { withTimezone: true }),
  viewCount: integer("view_count").notNull().default(0),
  bookClickedAt: timestamp("book_clicked_at", { withTimezone: true }),
});

// ---------- Audit Instagram gratuit (site vitrine) ----------

/**
 * Audits lancés depuis l'outil gratuit du site (www.centuriegrowth.com/free-instagram-audit).
 * Sert de cache (24 h par compte), de limite anti-abus (par empreinte d'IP, jamais l'IP elle-même)
 * et de liste des comptes qui ont testé l'outil. Données Instagram publiques uniquement.
 */
export const instagramAudits = pgTable("instagram_audits", {
  id: uuid("id").primaryKey().defaultRandom(),
  username: text("username").notNull(),
  ipHash: text("ip_hash").notNull(),
  score: integer("score"),
  result: jsonb("result"),
  /** true si le résultat vient du cache (pas d'appel à l'API Instagram). */
  cached: boolean("cached").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  bookClickedAt: timestamp("book_clicked_at", { withTimezone: true }),
});
