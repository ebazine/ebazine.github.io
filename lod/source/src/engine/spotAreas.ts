// What a spot check looks at: real items, area by area. Each check says what to look at, and which controls it shows in practice.
import { PROC_INDICATORS } from './defaults';

export interface SpotQ { key: string; q: string; look: string; ctl: string[] }
export interface SpotArea {
  id: string; group: string; title: string; one: string;
  /** What to choose, and how. */ pick: string;
  /** Words for the fields of an item. */ who: string; what: string;
  /** Two figures to set against each other: what the papers say, and what you found. */ count?: { a: string; b: string; both?: boolean; same?: boolean };
  /** False where the item is not itself an expense. */ money: boolean;
  /** Where to follow the same spending next. */ next: string[];
  signs?: string[]; qs: SpotQ[];
}
const q = (key: string, text: string, look: string, ...ctl: string[]): SpotQ => ({ key, q: text, look, ctl });

/** Warning signs that apply to any item. Purchases have their own list. */
export const SIGNS = [
  'Only copies were shown', 'A paper was made or signed after we asked', 'Changes or correction fluid on a paper', 'Same handwriting or layout on papers from different suppliers',
  'Invoice numbers in a row from one supplier', 'Paid in cash although a transfer was possible', 'Someone tried to steer what we looked at', 'Staff could not explain it',
];

export const SPOT_GROUPS = ['What was paid', 'What was bought', 'People and travel', 'Activities', 'Money held and passed on', 'Systems and safety'];

export const SPOT_AREAS: SpotArea[] = [
  { id: 'pay', group: 'What was paid', title: 'Payments and invoices', one: 'payment', who: 'Paid to', what: 'For what', money: true, next: ['proc', 'goods', 'consult', 'events'],
    pick: 'Pick from the ledger, not from a list or a binder that the partner prepared. Ask for the original papers for each one.', qs: [
      q('invoice', 'Is there an original invoice, made out to the partner?', 'Name, date, number and what was bought. Put it next to other invoices from the same supplier: do the numbers, the layout and the stamp make sense?', 'F.04', 'F.15'),
      q('approved', 'Was it approved before it was paid, by someone who may do so?', 'Compare the dates of the request, the approval and the transfer. Check the signature against the list of who may approve what.', 'F.04', 'O.05'),
      q('payee', 'Is the supplier real, and did the money go to that supplier?', 'Look the supplier up, or call or visit. Compare the account on the bank statement with the one on the invoice or contract.', 'F.17'),
      q('bank', 'Does the bank statement show the same amount, date and payee?', 'Use the bank’s own statement, not a list from the accounting system. For cash, ask for the receipt signed by the person who got it.', 'F.05'),
      q('budget', 'Is it for the project, allowed, and within the budget line?', 'Ask which activity it served. Compare with the plan, the budget line and what the agreement does not allow.', 'F.07', 'B.08'),
      q('period', 'Did the cost arise in the agreed period?', 'The date of delivery counts, not only the date of payment. Look closely at the first and last weeks.', 'F.08'),
      q('once', 'Is it booked once, on the right project and line?', 'Search the ledger for the same payee and amount. Is the original stamped with the project and as paid, so that no other donor can be charged?', 'F.21', 'F.09'),
      q('tax', 'Is the tax receipt in order, and was tax withheld where it should be?', 'In Rwanda, an EBM receipt with the partner’s tax number. Check withholding on services.', 'R.05', 'R.03'),
    ] },
  { id: 'shared', group: 'What was paid', title: 'Rent and shared costs', one: 'cost', who: 'Paid to', what: 'Which cost', money: true, next: ['pay'],
    pick: 'Pick rent, audit, internet, electricity or management time that several projects pay for.', qs: [
      q('contract', 'Is there a valid contract, and does the invoice follow it?', 'Period, price and size. Visit the office: is it used as described?', 'P.05'),
      q('owner', 'Is the landlord or supplier free from ties to the partner?', 'Ask who owns the building or the company. Compare with the names of the board and the managers.', 'O.07'),
      q('key', 'Is there a written basis for how the cost is shared?', 'Such as staff time or floor space. It should be approved before the year, and the same for all donors.', 'F.09'),
      q('sum', 'Does the share charged follow that basis?', 'Work it out yourself from the figures for the month.', 'F.09'),
      q('actual', 'Is it an actual cost, and not a share of the budget?', 'A fixed percentage or a round sum each month is a sign that no one worked it out.', 'F.09', 'F.08'),
      q('double', 'Do all donors together pay no more than 100%?', 'Ask to see what each of the other projects was charged for the same invoice.', 'F.09'),
    ] },
  { id: 'tax', group: 'What was paid', title: 'Taxes and social security', one: 'month', who: 'Paid to', what: 'Which tax and month', money: true, next: ['staff'], count: { a: 'Due according to the payroll or invoices', b: 'Paid to the authority' },
    pick: 'Pick two months for each kind of tax. Take one of them from the end of the project year.', qs: [
      q('declared', 'Does the return match the payroll or the invoices for the month?', 'Compare the number of people and the total pay.', 'R.03', 'R.04'),
      q('paid', 'Did the money reach the authority?', 'The authority’s receipt and the bank statement, with the same amount and reference.', 'R.03', 'R.04'),
      q('time', 'Was it paid on time?', 'Fines and interest are not a cost for the project. Check that none was charged.', 'R.03', 'F.07'),
      q('people', 'Are the people on the return the people on the payroll?', 'Compare the names. Someone who is missing may lack insurance. Someone extra may not exist.', 'R.04', 'H.07'),
      q('vat', 'Has VAT been handled as the agreement says?', 'If the partner gets VAT back, the project should not bear it.', 'R.05'),
    ] },

  { id: 'proc', group: 'What was bought', title: 'Purchases and contracts', one: 'purchase', who: 'Supplier', what: 'What was bought', money: true, next: ['goods', 'pay'], signs: PROC_INDICATORS,
    pick: 'Pick from the payments, and then ask for the file. Take the largest, one just below a limit, one from a supplier that wins often, and one without competition.', qs: [
      q('need', 'Did someone ask for this before the buying began?', 'A dated request with quantity and purpose, that fits the plan. Look for one need split over several small purchases.', 'P.06'),
      q('method', 'Was the right way of buying used for the amount?', 'Compare the total with the limits in the rules, counting all purchases of the same kind.', 'P.06'),
      q('compete', 'Were the quotes or bids real and independent?', 'Call or visit a supplier that lost, and ask if it sent a quote. Compare the layout, the dates, the phone numbers and the mistakes.', 'P.02'),
      q('coi', 'Did those who chose the supplier declare that they have no ties to it?', 'Signed declarations. Compare the owners of the company with the names of staff and board.', 'O.07'),
      q('eval', 'Is it clear why this supplier won?', 'Points or prices set against the conditions given beforehand. If the cheapest did not win, there must be a reason in writing.', 'P.07'),
      q('price', 'Is the price normal?', 'Get a price yourself, by phone, online or in a shop, for the same thing. Write down where and when.', 'V.03'),
      q('supplier', 'Does the supplier exist, and can it deliver this?', 'Registration, address and line of business. Visit if you can. Was it checked against sanctions lists?', 'C.07'),
      q('accepted', 'Was the delivery checked before it was paid?', 'A delivery note signed by someone other than the buyer, with quantities. For works, a completion certificate.', 'P.08'),
      q('matched', 'Do the order, the delivery note, the invoice and the payment agree?', 'Compare quantity, price and total. An increase needs an approved change to the contract.', 'P.08', 'P.05'),
    ] },
  { id: 'goods', group: 'What was bought', title: 'Goods, equipment and works', one: 'item', who: 'Supplier', what: 'What you are looking for', money: true, next: ['proc', 'pay'], count: { a: 'Number paid for', b: 'Number found' },
    pick: 'Start from an invoice and go and find the goods. Then turn around: pick things you see, and find them in the papers. Do not say in advance which ones.', qs: [
      q('there', 'Did you see it yourself?', 'Go to where it is. Take a photo with something that shows the place. A photo sent by the partner is weaker evidence.', 'L.01', 'P.08'),
      q('same', 'Is it what was ordered and paid for?', 'Make, model, size, quality and serial number against the invoice. For works, measure: length, thickness, number of rooms.', 'P.08', 'V.05'),
      q('works', 'Does it work, and was it new?', 'Switch it on. Look for wear, old labels and missing parts.', 'V.05'),
      q('used', 'Is it used for the project, by those it was meant for?', 'Ask the user what it is for, and since when. Is it still in its box?', 'L.01', 'V.04'),
      q('marked', 'Is it marked and in the register, with the right place and user?', 'Compare the tag and the serial number with the register.', 'L.01'),
      q('signed', 'Does the person who signed for the delivery confirm it?', 'Ask what came, how many and when, before you show the paper.', 'P.08'),
    ] },
  { id: 'fuel', group: 'What was bought', title: 'Vehicles and fuel', one: 'vehicle and month', who: 'Fuel station or garage', what: 'Vehicle and month', money: true, next: ['pay', 'travel'], count: { a: 'Litres bought', b: 'Litres that the distance explains' },
    pick: 'Pick one or two vehicles and one month. Take the one with the highest cost per kilometre.', qs: [
      q('log', 'Is the logbook filled in for each trip?', 'Date, driver, purpose, and kilometres before and after. Compare the last entry with the meter in the car.', 'L.02'),
      q('distance', 'Does the fuel fit the distance?', 'Divide the kilometres by the litres. Compare with what is normal for the car.', 'L.02'),
      q('receipt', 'Do the fuel receipts match the vehicle and the day?', 'Number plate, date, place and size of the tank. Was the car there on that day?', 'L.02', 'F.04'),
      q('trips', 'Were the trips for the project?', 'Compare with the travel plans and activity reports. Look at weekends and holidays.', 'L.02'),
      q('repairs', 'Were the repairs done?', 'Look at the new part, and ask for the old one. Do the same repairs come back?', 'L.02', 'P.08'),
    ] },

  { id: 'staff', group: 'People and travel', title: 'Salaries and staff', one: 'person', who: 'Name or staff number', what: 'Post and month', money: true, next: ['tax'], count: { a: 'Pay in the payroll', b: 'Pay in the contract', both: true },
    pick: 'Pick names from the payroll, some of them in field offices, and one who joined or left during the period. Then pick a person you meet, and find them on the payroll.', qs: [
      q('person', 'Did you meet or speak to the person?', 'Ask what they do, since when, and for which project. Check their identity without keeping a copy.', 'H.07'),
      q('contract', 'Is there a signed contract for the post and period?', 'Title, dates, pay and place of work. Is the post in the budget?', 'H.02'),
      q('pay', 'Does the pay follow the contract and the pay scale?', 'Allowances and overtime too. A rise needs a signed decision with a date.', 'H.03'),
      q('time', 'Do the timesheets show the time charged to the project?', 'Signed by the person and the manager, month by month. The same split every month is a sign that it was filled in afterwards.', 'H.04'),
      q('share', 'Do all projects together pay no more than 100% of the salary?', 'Ask for the split between all donors for the month.', 'F.09', 'H.04'),
      q('account', 'Was the pay sent to the person’s own account?', 'Compare the name and number with the bank file. Two people with one account need an explanation.', 'H.07'),
      q('there', 'Was the person employed and at work in the month?', 'Leave records, attendance, and the date of joining or leaving.', 'H.06', 'H.08'),
      q('deduct', 'Were tax and social security taken off and paid in?', 'Compare the payslip with the monthly return.', 'R.03', 'R.04'),
    ] },
  { id: 'hire', group: 'People and travel', title: 'Recruitment', one: 'recruitment', who: 'Post', what: 'Who was hired, and when', money: false, next: ['staff'],
    signs: ['The advert was out for only a few days', 'The advert fits one person too well', 'Only one candidate was interviewed', 'The scores were written by one hand or changed', 'The person began before the decision', 'Staff could not explain the choice'],
    pick: 'Pick from the list of staff who joined, not from the files you are offered. Take one key post, one that was filled fast, and one in a field office.', qs: [
      q('need', 'Was the post approved, with a job description, before it was advertised?', 'Dates, and who approved it. Is it in the budget, at that level of pay?', 'O.08', 'H.01'),
      q('advert', 'Was the post advertised openly, and for long enough?', 'See the advert itself: where it was published, from when to when, and if the demands fit the job. Two weeks is normal.', 'H.01'),
      q('same', 'Were all candidates judged in the same way?', 'The list of those who applied, the shortlist, and the scores of each person on the panel. Work out the total yourself.', 'H.01'),
      q('coi', 'Did those who chose declare that they have no ties to the candidates?', 'Signed before the interviews. Compare the names with those of staff, managers and board.', 'O.07'),
      q('checks', 'Were the references, diplomas and background checked before the contract?', 'Notes from the calls, with dates. For work with children or others at risk, also a check for earlier abuse.', 'H.01', 'T.03'),
      q('approved', 'Was the best candidate hired, and the decision approved?', 'Compare the scores with the contract. If someone else was hired, there must be a reason in writing.', 'H.01', 'O.05'),
      q('other', 'Does a candidate who was not hired confirm the process?', 'Call one that you choose yourself. Ask when they applied, if they were interviewed, and if anyone asked for something in return.', 'H.01'),
      q('pay', 'Do the contract and the pay match what was advertised?', 'Title, level, length and start date. Did the person begin after the contract was signed?', 'H.02', 'H.03'),
    ] },
  { id: 'consult', group: 'People and travel', title: 'Consultants and services', one: 'assignment', who: 'Consultant or company', what: 'The assignment', money: true, next: ['proc', 'pay'], count: { a: 'Days invoiced', b: 'Days shown by the contract, reports and results' },
    pick: 'Pick the largest, and one with vague wording such as “support” or “coordination”.', qs: [
      q('chosen', 'Was the consultant chosen in competition, or is there a good reason why not?', 'Other candidates, and points or prices set against the conditions.', 'P.02'),
      q('contract', 'Does the contract say what to deliver, for how many days and at what price?', 'Signed before the work began.', 'P.05'),
      q('result', 'Can you read, see or hear the result?', 'Ask for the report or the training material. Open it, and check who wrote it and when.', 'P.05', 'P.08'),
      q('own', 'Is it the consultant’s own work, and worth the days?', 'Search for a few sentences from it online and in earlier reports. Ask the person who used it.', 'V.03'),
      q('ties', 'Is the consultant someone other than staff, a board member or a relative?', 'Compare with the payroll and the board. The same person may not get a salary and a fee for the same time.', 'O.07', 'H.02'),
      q('rate', 'Is the daily rate normal?', 'Compare with other assignments, and with the limits in the agreement.', 'V.03'),
      q('tax', 'Was tax withheld and paid in?', 'The certificate, or the monthly return with the name on it.', 'R.03'),
    ] },
  { id: 'travel', group: 'People and travel', title: 'Travel and per diem', one: 'trip', who: 'Traveller', what: 'Where, when and why', money: true, next: ['fuel', 'events'], count: { a: 'Days paid', b: 'Days shown by the papers' },
    pick: 'Pick those who travel most, one trip by a manager, and one that covers a weekend.', qs: [
      q('approved', 'Was the trip approved beforehand, with a purpose for the project?', 'Date of approval against date of departure. Managers’ trips should be approved by someone above them.', 'F.04', 'O.05'),
      q('real', 'Did the trip take place?', 'Boarding pass, hotel bill, visitors’ book or logbook. Call the place that was visited.', 'F.04'),
      q('rate', 'Is the per diem at the right rate, for the right number of days?', 'Compare with the approved rates, and with the times of departure and return.', 'F.04', 'B.08'),
      q('meals', 'Was it reduced for meals and rooms that someone else paid for?', 'Look at the invitation and the hotel bill.', 'F.04'),
      q('overlap', 'Was the person nowhere else on those days?', 'Compare with leave, attendance at workshops, other trips and other donors.', 'F.09', 'H.08'),
      q('report', 'Is there a trip report that says what came out of it?', 'Written by the traveller, and specific to this trip.', 'M.04'),
    ] },

  { id: 'events', group: 'Activities', title: 'Workshops and training', one: 'event', who: 'Venue or organiser', what: 'Event, place and date', money: true, next: ['pay', 'travel', 'results'], count: { a: 'Participants paid for', b: 'Participants confirmed' },
    pick: 'Pick the most expensive, one in the field, and one near the end of the period.', qs: [
      q('held', 'Did the event take place?', 'Call the venue. Photos with a date, the agenda, and reports from others who were there.', 'V.02'),
      q('list', 'Is the attendance list real?', 'The original, day by day. Look for the same pen and handwriting, or the same names at events on the same day.', 'V.04'),
      q('call', 'Do participants confirm that they came and what they received?', 'Call at least five that you choose yourself. Ask about days, meals and money, before you say what the list shows.', 'V.04', 'M.05'),
      q('cost', 'Do meals, rooms and hall fit the number who came?', 'Compare the venue’s invoice with the list for each day.', 'P.08', 'V.03'),
      q('paid', 'Were allowances paid as the rules say, and to the participants themselves?', 'Signatures or transfers, one for each person. Sitting allowances and doubled per diem should not occur.', 'F.06', 'B.08'),
      q('right', 'Were they the people that the activity was meant for?', 'Compare with the plan. How many were staff, or came every time?', 'V.04'),
    ] },
  { id: 'stores', group: 'Activities', title: 'Stores and distributions', one: 'distribution', who: 'Place or store', what: 'What was handed out, and when', money: true, next: ['goods', 'results'], count: { a: 'Handed out according to the papers', b: 'Confirmed by the recipients' },
    pick: 'Pick one store to count, and one distribution to follow all the way to the people who received it.', qs: [
      q('stock', 'Does the stock on the shelf match the stock card?', 'Count three to five kinds of goods yourself, before you look at the card.', 'V.05'),
      q('flow', 'Do the papers follow the goods from purchase to recipient?', 'Bought, received, moved, handed out, left over. The figures should add up.', 'V.05'),
      q('list', 'Were the recipients chosen by clear rules?', 'Compare five names with the rules. Who decided, and could people complain?', 'V.04', 'M.05'),
      q('sign', 'Did each recipient sign or give a mark?', 'Look for the same handwriting, missing names, and people who received twice.', 'V.05'),
      q('ask', 'Do recipients confirm what they got?', 'Visit or call at least five that you choose yourself. Ask what, how many and when.', 'V.04', 'V.05'),
      q('free', 'Did they get it without paying or giving anything in return?', 'Ask in private. If someone tells of abuse or demands for favours, stop, do not write down who it was, and report it through the proper channel.', 'T.05', 'M.05'),
    ] },
  { id: 'cashout', group: 'Activities', title: 'Cash and mobile money to people', one: 'payment round', who: 'Bank or mobile operator', what: 'Round, place and date', money: true, next: ['results'], count: { a: 'Amount sent', b: 'Amount confirmed as received' },
    pick: 'Pick one payment round. Then pick at least ten recipients yourself from the full list.', qs: [
      q('list', 'Is the list approved, with each person only once?', 'Sort by phone number, identity number and name. Look for staff and their relatives.', 'V.04', 'F.19'),
      q('match', 'Does the operator’s own report match the approved list?', 'Names, numbers and amounts, line by line or in a sheet. Get the report from the operator if you can.', 'F.19'),
      q('got', 'Do recipients confirm the amount and the date?', 'Call or visit those you chose. Ask how much they got before you say what the list shows.', 'F.19', 'V.04'),
      q('cut', 'Did they keep all of it?', 'Ask if someone asked for a share, a fee or a favour. Do not write down who told you.', 'M.05', 'C.03'),
      q('left', 'Did money that was not paid out come back?', 'Failed and unclaimed payments should be on the project’s account.', 'F.19', 'F.13'),
      q('rights', 'Do two people have to approve a payment round in the system?', 'Ask them to show it on the screen.', 'F.19', 'F.03'),
    ] },
  { id: 'results', group: 'Activities', title: 'Activities and results on site', one: 'activity', who: 'Place', what: 'Activity as reported to the donor', money: false, next: ['events', 'goods'], count: { a: 'Reported', b: 'Confirmed by you' },
    pick: 'Pick from the latest report to the donor, not from what the partner wants to show. Choose the place yourself, and say so late.', qs: [
      q('done', 'Has it been done, where and when the report says?', 'Go there. Ask people nearby who are not staff.', 'V.02'),
      q('number', 'Do the numbers in the report have a source?', 'Follow one figure back to the lists behind it. Is anyone counted twice?', 'V.02', 'M.04'),
      q('quality', 'Is the quality what was planned?', 'Compare with the plan or the drawing. Is it in use?', 'V.05'),
      q('people', 'Do the people it is for know it, use it and value it?', 'Talk to a few without staff present. Do they know how to complain?', 'V.04', 'M.05'),
      q('cost', 'Does what you see fit what it cost?', 'Compare the spending on the activity with what is there.', 'V.02', 'V.03'),
      q('told', 'Has the donor been told about delays and problems?', 'Compare what you saw with the last report.', 'V.07', 'O.09'),
    ] },

  { id: 'advance', group: 'Money held and passed on', title: 'Advances', one: 'advance', who: 'Given to', what: 'For what', money: true, next: ['travel', 'events'], count: { a: 'Amount given', b: 'Amount shown by receipts or paid back', both: true },
    pick: 'Pick the oldest, the largest, and one given to a manager.', qs: [
      q('purpose', 'Was it approved for a set purpose and amount?', 'A dated request that fits an activity. Not a loan.', 'F.10', 'F.04'),
      q('one', 'Did the person have no other advance open?', 'Look at the list of open advances on the day it was given.', 'F.10'),
      q('time', 'Was it accounted for on time?', 'Compare the date with the limit in the rules.', 'F.10'),
      q('receipts', 'Do the receipts support what was spent?', 'Go through each one: date, place, what it was. They should match the activity.', 'F.10', 'F.15'),
      q('rest', 'Was the rest paid back?', 'See it on the bank statement or in the cash book, on that day.', 'F.10', 'F.06'),
      q('booked', 'Was it booked as an advance until then, and not as a cost?', 'Look at the first entry. A cost in the report before the receipts are in is too early.', 'F.08', 'F.10'),
    ] },
  { id: 'bank', group: 'Money held and passed on', title: 'Bank accounts', one: 'account and month', who: 'Bank', what: 'Account (last digits) and month', money: false, next: ['pay'], count: { a: 'Balance in the books', b: 'Balance on the bank’s statement', same: true },
    pick: 'Pick the last month of the period and one more. Ask for a statement straight from the bank, or see it in the online bank.', qs: [
      q('recon', 'Has the difference between the books and the bank been explained?', 'Each item in the reconciliation. Follow one to the next statement.', 'F.05'),
      q('second', 'Was the reconciliation made by one person and checked by another, on time?', 'Names and dates. Neither should be able to pay on their own.', 'F.05', 'F.03'),
      q('old', 'Are there no old items left open?', 'Cheques and transfers older than three months.', 'F.05'),
      q('all', 'Are all accounts known and in the partner’s name?', 'Ask the bank to confirm all accounts and who may sign. Compare with the books.', 'F.20', 'F.04'),
      q('loans', 'Has the project’s money stayed with the project?', 'Look for transfers to other accounts and back again.', 'F.13', 'F.09'),
      q('interest', 'Are interest and exchange gains accounted for?', 'Find them on the statement and then in the report to the donor.', 'F.13', 'F.12'),
    ] },
  { id: 'forward', group: 'Money held and passed on', title: 'Money passed on to others', one: 'transfer', who: 'Organisation', what: 'Which transfer', money: true, next: ['results', 'pay'], count: { a: 'Reported as spent', b: 'Shown by their papers', both: true },
    pick: 'Pick at least one organisation and go there. Use the same checks on its own payments.', qs: [
      q('agreement', 'Does the agreement pass on the donor’s conditions?', 'Audit, access to papers, corruption, procurement and repayment.', 'S.04'),
      q('checked', 'Was the organisation checked before the first transfer?', 'A dated assessment, and a check against sanctions lists.', 'S.05', 'C.07'),
      q('arrived', 'Did the full amount arrive, when it should?', 'The organisation’s own bank statement. Ask if anyone wanted something in return.', 'S.07'),
      q('papers', 'Do its papers support what it reported?', 'Pick five payments from its ledger, and see the invoices there.', 'S.06', 'S.07'),
      q('visit', 'Has the partner followed up, and acted on what it found?', 'Visit reports with dates, and what happened afterwards.', 'S.06'),
      q('onward', 'Has the money stopped there?', 'Ask if some of it was passed on again, and to whom.', 'S.07'),
      q('unspent', 'Has money that was not used been reported or paid back?', 'Compare what was transferred, spent and left in the bank.', 'F.13', 'S.06'),
    ] },

  { id: 'it', group: 'Systems and safety', title: 'IT security', one: 'system or device', who: 'User', what: 'System or device', money: false, next: [],
    signs: ['Passwords on paper or shared', 'Someone who has left still has access', 'Private email used for payments or personal data', 'Programs without a licence or updates', 'A supplier changed bank account by email', 'Staff could not explain it'],
    pick: 'Pick the online bank, the accounting system, and one computer or phone with personal data. Sit next to the user and let them show you. Never ask for a password.', qs: [
      q('users', 'Do only the right people have access?', 'See the list of users on the screen. Compare it with the staff list, and look for people who have left and for accounts without a name.', 'D.02'),
      q('login', 'Does each person log in with their own account and a second step?', 'Watch the user log in, but look away from the password. A code by phone or an app is a second step.', 'D.02', 'F.18'),
      q('two', 'Does it take two people to send a payment?', 'Ask them to show the rights in the online bank. Each person keeps their own code or device.', 'F.18', 'F.03'),
      q('change', 'Are new bank details checked by a call to a known number?', 'Ask for the last change of a supplier’s account. Who called, which number, and when?', 'F.17', 'D.05'),
      q('devices', 'Is the device locked, up to date and protected if it is stolen?', 'Screen lock, latest update, virus protection, and encryption of the disk. Who owns it?', 'D.02', 'D.05'),
      q('data', 'Is sensitive information about people kept where only a few can see it?', 'Ask who can open the folder or the list. Look for copies in email, chats and on memory sticks. Do not copy any of it.', 'D.06'),
      q('backup', 'Can lost files be brought back?', 'Ask for one file from last month to be restored while you wait. Is a copy kept somewhere else?', 'D.03'),
      q('incident', 'Do staff know what to do about a false email or a lost device?', 'Ask two users what they would do and whom they would tell. Has it happened, and what was done?', 'D.05', 'D.04'),
    ] },
  { id: 'safe', group: 'Systems and safety', title: 'Security and protection', one: 'office or place', who: 'Who you spoke to, by role', what: 'Office or place, and date', money: false, next: ['results'],
    signs: ['Staff are afraid to speak', 'A manager wants to sit in on every talk', 'No one can say how to report abuse', 'Names of participants lie open', 'Incidents that were not written down'],
    pick: 'Pick the office or place with the highest risk, and one that head office seldom visits. Do not go where it is not safe for you or for those you meet.', qs: [
      q('plan', 'Is there a security plan for this place, and do staff know it?', 'Ask two people what they do in an emergency and whom they call. Compare with the plan and its date.', 'H.10'),
      q('log', 'Are incidents written down and followed up?', 'See the last three. What changed afterwards?', 'H.10'),
      q('move', 'Are trips, cash and papers moved in a safe way?', 'Who knows where the car is? How much cash is carried, by whom, and is it insured?', 'H.10', 'F.06'),
      q('report', 'Do staff and participants know how to report abuse, and can they do it safely?', 'Ask a few, in private. Look for posters, numbers and a contact who is not a manager. Try the number.', 'T.05', 'M.05'),
      q('people', 'Have all who meet participants signed the code of conduct and been trained?', 'Pick three names, also volunteers and drivers. See the signature and the date.', 'T.02', 'T.04'),
      q('names', 'Are the names of participants protected?', 'Look at how lists, photos and case notes are kept. Could someone who walks in read them?', 'D.06'),
      q('told', 'Is the donor told when something serious happens?', 'Compare the list of incidents with the reports to the donor. Do not ask those affected to tell you their story.', 'T.05', 'O.09'),
    ] },
];
export const SPOT = Object.fromEntries(SPOT_AREAS.map(a => [a.id, a])) as Record<string, SpotArea>;
