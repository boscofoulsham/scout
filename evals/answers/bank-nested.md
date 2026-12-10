# Nested notes (fictional)

Written in round 22, before that round's reader changes, to check blocks inside list items and lists after quotes.

## Checkout redesign

I redesigned the mobile checkout for a homeware shop.

> "Too many fields" (survey comment)
- I cut the form from 14 fields to 6.
- I added card scanning on mobile.
- Mobile conversion rose by 22% in a month.

## Supplier survey

- I ran a survey of 200 suppliers about late payments.
- > Supplier said: we waited 90 days for one invoice
- I moved invoices to weekly payment runs.
- Late payments fell from 40 a month to 3.

## Database clean-up

- I wrote a clean-up script for our customer database:

    ```sql
    DELETE FROM customers WHERE email IS NULL;
    ```

- I ran it on a copy first and checked 500 records by hand.
- Duplicate records fell by 90%.

## Refund flow

I rebuilt the refund flow for our support team.
**Refunds now take 2 days instead of 14.**
- I did the payments part myself. <!-- private
- note: the old vendor was awful
-->
- We saved £5k a year in fees.
