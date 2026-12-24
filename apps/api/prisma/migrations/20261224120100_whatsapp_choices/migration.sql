-- Whoever turned these reminders off by SMS does not want them on the same phone by WhatsApp.
INSERT INTO "notification_preferences" ("person_id", "kind", "channel")
SELECT "person_id", "kind", 'WHATSAPP' FROM "notification_preferences"
WHERE "channel" = 'SMS' AND "kind" IN ('CONTRIBUTION', 'MEETING');
