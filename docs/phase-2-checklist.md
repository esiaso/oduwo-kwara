# Phase 2 testing checklist

About 25 minutes with the sample family. Start from fresh sample data (see "Update from Phase 1" in the README).
Every password is `sample-password`. Use a private window for the second person.

**As the treasurer** (`treasurer@example.com`)

- [ ] Set up the authenticator app. Home shows an approved expense to pay and a rejected one.
- [ ] Record an M-Pesa payment of 6,000 for Faith Adhiambo and Dennis Kiplagat together. Press "Fill in what they owe", save, and print the receipt.
- [ ] Record another payment with the same M-Pesa code. It is refused and names the first receipt.
- [ ] Try to pay a contribution for Hassan Ali Juma. He is not a member, so he cannot be chosen, but he can be the payer.
- [ ] Under Money, Contributions, tap "Not paid". Open someone and read their statement.
- [ ] Enter an expense from the General Fund with a photo of a receipt, and send it for approval.
- [ ] Enter an expense larger than the fund holds. It is stopped, and the message says how much is available.
- [ ] Open the receipt you made first, press "This is wrong", and ask for a correction.

**As the committee** (`committee@example.com`, then `committee2@example.com`)

- [ ] Under Approvals, approve the new expense with both logins. After the first it still waits for one more.
- [ ] Reject something. You have to give a reason.
- [ ] Approve the correction with one login. The receipt now says "Reversed" and the fund goes down.

**Family rule**

- [ ] As the treasurer, enter an expense paid to Mercy Mueni Onyango. `committee2` is her husband and cannot approve it.

**Back as the treasurer**

- [ ] Record that the approved expense was paid. The fund goes down, and it appears in the fund's list.
- [ ] Change the rejected expense and send it again. The committee decides from the start.

**As the member** (`member@example.com`)

- [ ] "My contributions" shows your own payments, and the receipt shows only your share.
- [ ] Your young children's records have a Contributions button. Other people's do not.
- [ ] Appeals shows what was raised. Fund balances and expenses are not shown.

**As the auditor** (`auditor@example.com`)

- [ ] You can open every payment, expense and fund, but there is no button to change anything.
