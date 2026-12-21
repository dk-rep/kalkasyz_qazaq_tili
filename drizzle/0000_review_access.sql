CREATE TABLE `review_attempts` (
	`owner_key` text PRIMARY KEY NOT NULL,
	`attempts` integer NOT NULL,
	`reset_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `review_grants` (
	`token_digest` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL
);
