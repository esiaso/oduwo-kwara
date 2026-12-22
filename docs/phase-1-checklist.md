# Phase 1 testing checklist

About 20 minutes with the sample family. A phone-sized window works well.

**As the clerk** (`clerk@example.com`)

- [ ] Home shows 60 people and one record to check. Open it, read it, and mark it as checked.
- [ ] Find Pamela Atieno Ouma. Register a child for her, born 2016, with consent and membership. The child gets their own member number.
- [ ] Register the same child again with the names swapped. You are warned before saving.
- [ ] Try to register a child who is older than their mother. It is refused.
- [ ] Register a second wife for a married man. Both marriages show as current.
- [ ] Record a death for a member. The membership ends, the number stays, and the person remains in the tree.
- [ ] Under More, Import people: download the template, upload it with a mistake, and see that nothing is saved.

**The family tree**

- [ ] Zoom, move, and close and open a branch.
- [ ] Find someone, then see only their ancestors or descendants.
- [ ] Ask how two people are related.
- [ ] Save the tree as a PDF. On a phone, try both the list and the drawing.

**As the member** (`member@example.com`)

- [ ] Your own record and your young children's show full details.
- [ ] Another family's child shows only a name and place in the tree: no photo, age or birth date.
- [ ] There is no way to register or edit anyone.

**As the administrator** (`admin@example.com`)

- [ ] Set up the authenticator app when asked.
- [ ] Add a user, open their link in a private window, and choose a password.
- [ ] Change the yearly contribution from a future date.
- [ ] Open the activity log and find what you did as the clerk. Press "Check for tampering".

**Backups**

- [ ] Run `scripts/backup.sh`, change someone's name, restore, and see the old name again.
