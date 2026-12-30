//! Reads a QuickBooks Desktop company file and writes its content as JSON for
//! the Karvstock Analyst. It runs as its own process, so a damaged file
//! cannot take the Analyst down. It opens the company file read-only.
//!
//!     qbwread export <company.qbw> <empty folder>
//!     qbwread table  <company.qbw> <table> <first row> <rows>
//!     qbwread csv    <company.qbw> <table> <file.csv>
//!     qbwread version
//!
//! Author: Elies Bazine. Reading is done by the qbw library, https://github.com/2xf-org/qbw

use std::collections::{BTreeMap, HashMap};
use std::error::Error;
use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::Path;
use std::process::ExitCode;

use qbw::aging::{Aged, AgingOptions};
use qbw::check::{Figure, Subject};
use qbw::names::{Channel, Contact, Name};
use qbw::reports::{EarlierProfit, Section, SectionAccount};
use qbw::sa17::{Source, Value as Stored};
use qbw::transactions::{LastAction, PostingState};
use qbw::{AccountId, AsOf, Company, LeftOut, Money, NameId, Period, Side, TransactionId};
use serde_json::{Map, Value, json};

type Res<T> = Result<T, Box<dyn Error>>;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let done = match args[..] {
        ["version"] => {
            println!("qbwread {} with qbw 202611.24.0", env!("CARGO_PKG_VERSION"));
            Ok(())
        }
        ["export", file, dir] => open(file).and_then(|c| export(&c, Path::new(dir))),
        ["table", file, table, first, rows] => open(file).and_then(|c| {
            let page = page(&c, table, first.parse()?, rows.parse()?)?;
            println!("{page}");
            Ok(())
        }),
        ["csv", file, table, to] => open(file).and_then(|c| csv(&c, table, to)),
        _ => Err("usage: qbwread export|table|csv|version".into()),
    };
    match done {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("error: {}", explain(error.as_ref()));
            ExitCode::FAILURE
        }
    }
}

fn open(file: &str) -> Res<Company> {
    Ok(Company::open(file)?)
}

/// Says what a refusal means for the person at the screen.
fn explain(error: &(dyn Error + 'static)) -> String {
    let detail = error.to_string();
    if let Some(error) = error.downcast_ref::<qbw::Error>() {
        match error {
            qbw::Error::Database(qbw::sa17::Error::Format { .. }) => {
                return format!("this company file uses a database format that the reader does not support. Files from older QuickBooks versions have to be opened in QuickBooks ({detail})");
            }
            qbw::Error::Database(qbw::sa17::Error::NoKey { .. }) => {
                return format!("the reader could not unlock this file. It may be encrypted with a database password, damaged, or not a company file ({detail})");
            }
            qbw::Error::NotACompany { .. } => {
                return format!("this is a database, but not a QuickBooks company file ({detail})");
            }
            _ => {}
        }
    }
    detail
}

fn m(money: Money) -> Value {
    json!(money.amount().to_string())
}

fn om(money: Option<Money>) -> Value {
    money.map_or(Value::Null, m)
}

fn left(left: &LeftOut) -> Value {
    json!({ "rows": left.rows, "pages": left.pages, "tables": left.unread_tables })
}

fn text(value: impl ToString) -> Value {
    json!(value.to_string())
}

fn opt(value: Option<impl ToString>) -> Value {
    value.map_or(Value::Null, text)
}

fn seconds(time: Option<qbw::UnixTime>) -> Value {
    match time {
        Some(time) if time.seconds() > 0 => json!(time.seconds()),
        _ => Value::Null,
    }
}

/// Runs one part. A part that this file cannot give is reported, and the rest
/// is still read.
fn part(out: &mut Map<String, Value>, gaps: &mut Vec<Value>, name: &str, made: qbw::Result<Value>) {
    match made {
        Ok(value) => {
            out.insert(name.to_owned(), value);
        }
        Err(error) => gaps.push(json!({ "part": name, "reason": error.to_string() })),
    }
}

struct Lines(BufWriter<File>);

impl Lines {
    fn new(path: &Path) -> Res<Self> {
        Ok(Self(BufWriter::new(File::create_new(path)?)))
    }
    fn put(&mut self, value: &Value) -> Res<()> {
        serde_json::to_writer(&mut self.0, value)?;
        self.0.write_all(b"\n")?;
        Ok(())
    }
    fn end(mut self) -> Res<()> {
        Ok(self.0.flush()?)
    }
}

fn export(company: &Company, dir: &Path) -> Res<()> {
    fs::create_dir_all(dir)?;
    let mut out = Map::new();
    let mut gaps = Vec::new();
    let names = company.names()?;
    let accounts = company.accounts()?;
    let account = |id: AccountId| accounts.full_name(id).map_or_else(|| format!("(account {id})"), str::to_owned);
    let name = |id: NameId| names.full_name(id).map_or_else(|| format!("(name {id})"), str::to_owned);

    let info = company.info()?;
    out.insert("company".into(), json!({
        "name": info.name, "legal_name": info.legal_name, "address": info.address_lines, "phone": info.phone,
        "email": info.email, "website": info.website, "started": opt(info.started), "created": seconds(info.created),
        "year": info.version.year, "update": info.version.update, "edition": info.version.edition,
        "newest_used": info.version.newest_used,
    }));
    let prefs = company.preferences()?;
    out.insert("preferences".into(), json!({
        "closing_date": prefs.closing_date, "multicurrency": prefs.uses_multicurrency, "classes": prefs.uses_classes,
        "inventory": prefs.uses_inventory, "fiscal_year_start": prefs.fiscal_year_start.number_from_month(),
    }));
    part(&mut out, &mut gaps, "users", company.users().map(|users| {
        users.iter().map(|u| json!({ "id": u.id.to_string(), "names": u.names })).collect()
    }));
    part(&mut out, &mut gaps, "facts", company.facts().map(|facts| {
        facts.iter().map(|f| json!({ "key": f.key, "value": f.value })).collect()
    }));

    out.insert("accounts".into(), accounts.iter().map(|a| json!({
        "name": account(a.id), "type": a.account_type.to_string(), "number": a.number, "description": a.description,
        "active": a.is_active, "balance": om(a.stored.as_ref().map(|s| s.amount)),
        "statement_date": opt(a.reconciling.as_ref().and_then(|r| r.statement_date)),
        "statement_balance": om(a.reconciling.as_ref().map(|r| r.statement_balance)),
        "created": seconds(a.created), "modified": seconds(a.modified),
    })).collect());

    let users: HashMap<String, String> = company.users().map(|users| {
        users.iter().filter_map(|u| Some((u.id.to_string(), u.names.first()?.clone()))).collect()
    }).unwrap_or_default();

    write_names(company, dir, &name)?;
    let columns = write_audit(company, dir, &name, &account)?;
    out.insert("audit_columns".into(), json!(columns));

    // Every transaction, with what it puts into the books.
    let ledger = company.ledger()?;
    let classes = company.classes()?;
    let home = prefs.home_currency;
    let mut lines = Lines::new(&dir.join("txns.jsonl"))?;
    let query = qbw::query::TransactionQuery::new()
        .posting(qbw::query::PostingFilter::All)
        .order(qbw::query::TransactionOrder::Date, qbw::query::Direction::Ascending);
    let mut kinds: BTreeMap<String, usize> = BTreeMap::new();
    let (mut offset, mut count, mut damaged) = (0, 0_usize, 0_usize);
    loop {
        let found = company.transactions(&query, qbw::Page::new(offset, 500))?;
        if found.rows.is_empty() {
            break;
        }
        offset += found.rows.len();
        for row in &found.rows {
            let t = match company.transaction(row.id) {
                Ok(Some(t)) => t,
                Ok(None) => continue,
                Err(_) => {
                    damaged += 1;
                    continue;
                }
            };
            *kinds.entry(t.kind.to_string()).or_default() += 1;
            let mut said: HashMap<String, (Option<String>, Option<String>, String)> = HashMap::new();
            for l in &t.lines {
                let class = l.class.and_then(|c| classes.full_name(c)).map(str::to_owned);
                said.insert(l.id.to_string(), (l.description.clone(), class, l.cleared.to_string()));
            }
            if let Some(own) = &t.own_line {
                let class = own.class.and_then(|c| classes.full_name(c)).map(str::to_owned);
                said.entry(own.id.to_string()).or_insert((t.memo.clone(), class, own.cleared.to_string()));
            }
            let own = t.own_line.as_ref().map(|own| own.id.to_string());
            let mut posted: Vec<Value> = Vec::new();
            for p in ledger.of_transaction(t.id) {
                let id = p.line.to_string();
                let (memo, class, cleared) = said.get(&id).cloned().unwrap_or((None, None, p.cleared.to_string()));
                let line = json!({
                    "account": account(p.account), "name": p.name.map(&name), "memo": memo, "class": class,
                    "amount": m(p.home_amount), "currency_amount": if p.amount.currency() == home { Value::Null } else { m(p.amount) },
                    "cleared": cleared, "own": Some(&id) == own.as_ref(),
                });
                if Some(&id) == own.as_ref() {
                    posted.insert(0, line);
                } else {
                    posted.push(line);
                }
            }
            damaged += usize::from(!t.damage.is_empty());
            lines.put(&json!({
                "id": t.id.to_string(), "no": t.sequence, "type": t.kind.to_string(), "date": t.date.to_string(),
                "num": t.number, "name": t.name.map(&name), "memo": t.memo, "due": opt(t.due_date),
                "created": seconds(t.created), "modified": seconds(t.modified),
                "user": t.edited_by.map(|u| { let u = u.to_string(); users.get(&u).cloned().unwrap_or(format!("user {u}")) }),
                "action": match t.last_action { LastAction::Entered => "entered", LastAction::Edited => "edited", LastAction::Voided => "voided", _ => "other" },
                "state": state(&t.posting), "total": om(t.home_total), "lines": posted,
                "links": links(company, t.id),
            }))?;
            count += 1;
        }
        eprintln!("progress {count} {}", found.row_count);
    }
    lines.end()?;
    out.insert("transactions".into(), json!({ "count": count, "damaged": damaged, "kinds": kinds }));
    out.insert("ledger_left_out".into(), left(&ledger.left_out()));

    reports(company, &mut out, &mut gaps, &account, &name)?;
    part(&mut out, &mut gaps, "check", company.check().map(|check| json!({
        "compared": check.compared.iter().map(|c| json!({ "what": c.what.to_string(), "looked_at": c.looked_at, "agreed": c.agreed })).collect::<Vec<_>>(),
        "findings": check.findings.iter().map(|f| json!({
            "what": f.what.to_string(),
            "subject": match &f.subject {
                Subject::Account(id) => account(*id), Subject::Name(id) => name(*id),
                Subject::Transaction(id) => match company.transaction_summary(*id) {
                    Ok(Some(t)) => format!("{} {}, {}", t.kind, t.number.as_deref().unwrap_or("without number"), t.date),
                    _ => format!("transaction {id}"),
                }, Subject::Fact(key) => key.clone(), other => format!("{other:?}"),
            },
            "transaction": match &f.subject { Subject::Transaction(id) => text(id), _ => Value::Null },
            "computed": figure(f.computed.as_ref()), "stored": figure(f.expected.as_ref()),
            "explained": !f.causes.is_empty(), "causes": f.causes.iter().map(|c| format!("{c:?}")).collect::<Vec<_>>(),
        })).collect::<Vec<_>>(),
        "left_out": left(&check.left_out),
    })));
    lists(company, &mut out, &mut gaps);
    stock(company, &mut out, &mut gaps);
    // Every page checksum, and every table against the number of rows that the
    // database itself recorded. Rows that are gone without a trace show here.
    let v = company.source().verify();
    out.insert("integrity".into(), json!({
        "ok": v.is_sound(), "problems": v.problems().iter().take(40).map(ToString::to_string).collect::<Vec<_>>(),
        "tables": v.tables(), "rows": v.rows(), "pages": v.pages(),
        "damaged_pages": v.damaged_pages(), "unreadable_rows": v.unreadable_rows(), "differing_tables": v.differing_tables(),
    }));
    out.insert("tables".into(), company.source().definitions().iter()
        .filter(|d| d.stores_rows() && !d.is_system())
        .map(|d| json!({ "name": d.name(), "rows": d.row_count(), "columns": d.columns().len() })).collect());
    out.insert("gaps".into(), Value::Array(gaps));
    let file = BufWriter::new(File::create_new(dir.join("book.json"))?);
    serde_json::to_writer(file, &Value::Object(out))?;
    Ok(())
}

fn figure(figure: Option<&Figure>) -> Value {
    match figure {
        Some(Figure::Money(money)) => m(*money),
        Some(Figure::Quantity(quantity)) => text(quantity),
        _ => Value::Null,
    }
}

fn state(state: &PostingState) -> String {
    format!("{state:?}").to_lowercase()
}

fn links(company: &Company, id: TransactionId) -> Value {
    let Ok(Some(links)) = company.links(id) else {
        return Value::Null;
    };
    links.iter().map(|l| json!({
        "relation": l.relation.to_string(), "type": l.other.kind.to_string(), "id": l.other.id.to_string(),
        "date": l.other.date.to_string(), "num": l.other.number, "amount": om(l.amount),
    })).collect()
}

/// Every name with its contact details, own fields and dates.
fn write_names(company: &Company, dir: &Path, full: &impl Fn(NameId) -> String) -> Res<()> {
    let mut lines = Lines::new(&dir.join("names.jsonl"))?;
    let fields = company.custom_fields().ok();
    for name in company.names()?.iter() {
        let (kind, id, contact, more, channels, active, created, modified, key, on_check, hired, origin) = match name {
            Name::Customer(c) => ("customer", c.id, &c.contact, Some(&c.additional_contacts), &c.channels, c.is_active, c.created, c.modified, c.owner_key, None, None, c.origin),
            Name::Vendor(v) => ("vendor", v.id, &v.contact, Some(&v.additional_contacts), &v.channels, v.is_active, v.created, v.modified, v.owner_key, v.name_on_check.clone(), None, v.origin),
            Name::Employee(e) => ("employee", e.id, &e.contact, None, &e.channels, e.is_active, e.created, e.modified, e.owner_key, e.name_on_check.clone(), e.hired, e.origin),
            Name::Other(o) => ("other", o.id, &o.contact, None, &o.channels, o.is_active, o.created, o.modified, o.owner_key, None, None, o.origin),
            _ => continue,
        };
        let mut own = Map::new();
        if let (Some(fields), Some(key)) = (&fields, key) {
            for field in fields.of(key) {
                let label = fields.definitions().iter()
                    .find(|d| d.position == field.position && match kind {
                        "customer" => d.is_for_customers, "vendor" => d.is_for_vendors, "employee" => d.is_for_employees, _ => true,
                    })
                    .map_or_else(|| format!("Field {}", field.position), |d| d.name.clone());
                own.insert(label, json!(field.text));
            }
        }
        // The library does not name tax numbers, so look at the stored row.
        let mut tax = Value::Null;
        if let Ok(table) = company.source().definition(origin.table)
            && let Ok(Some(row)) = company.stored_row(origin)
        {
            for (column, value) in table.columns().iter().zip(row.values()) {
                let c = column.name().to_lowercase();
                let is_tax = ["tax_id", "taxid", "tax_ident", "ssn", "social_sec", "ein_num", "fed_id"].iter().any(|k| c.contains(k))
                    && !["_type", "_bool", "tax_item", "tax_code"].iter().any(|k| c.contains(k));
                if is_tax && let Some(found) = value.as_str().filter(|v| v.chars().filter(char::is_ascii_digit).count() >= 5) {
                    tax = json!(found);
                }
            }
        }
        lines.put(&json!({
            "kind": kind, "name": full(id), "active": active, "created": seconds(created), "modified": seconds(modified),
            "name_on_check": on_check, "hired": opt(hired), "tax_id": tax, "fields": own,
            "contact": contact.as_ref().map(one_contact), "more": more.map(|all| all.iter().map(one_contact).collect::<Vec<_>>()),
            "channels": channels.iter().map(channel).collect::<Vec<_>>(),
        }))?;
    }
    lines.end()
}

fn channel(c: &Channel) -> Value {
    json!({ "label": c.label, "value": c.value })
}

fn one_contact(c: &Contact) -> Value {
    let a = &c.address;
    let mut address: Vec<&str> = a.street.iter().map(String::as_str).collect();
    if address.is_empty() {
        address = a.printed.iter().map(String::as_str).collect();
    }
    address.extend([&a.city, &a.state, &a.postal_code, &a.country].into_iter().flatten().map(String::as_str));
    json!({
        "company": c.company, "first": c.first_name, "last": c.last_name, "phone": c.phone, "alt_phone": c.alt_phone,
        "mobile": c.mobile, "email": c.email, "account_number": c.account_number, "address": address.join(", "),
    })
}

/// The audit trail as the file keeps it: one row per saved version. The
/// library reads only its users, so the columns are taken when they are there
/// and the caller is told which ones were.
fn write_audit(company: &Company, dir: &Path, name: &impl Fn(NameId) -> String, account: &impl Fn(AccountId) -> String) -> Res<Vec<&'static str>> {
    let mut lines = Lines::new(&dir.join("audit.jsonl"))?;
    let source = company.source();
    let Ok(table) = source.table("abmc_audit_header") else {
        lines.end()?;
        return Ok(Vec::new());
    };
    let at = |column: &str| table.columns().iter().position(|c| c.name() == column);
    let names: HashMap<i64, String> = company.names()?.iter().filter_map(|n| {
        let id = match n { Name::Customer(c) => c.id, Name::Vendor(v) => v.id, Name::Employee(e) => e.id, Name::Other(o) => o.id, _ => return None };
        Some((id.to_string().parse().ok()?, name(id)))
    }).collect();
    let accounts: HashMap<i64, String> = company.accounts()?.iter().filter_map(|a| Some((a.id.to_string().parse().ok()?, account(a.id)))).collect();

    // Amount and account of each version's own line, or its largest line.
    let mut sums: HashMap<(i64, i64), (bool, f64, String, Option<i64>)> = HashMap::new();
    let mut has_amount = false;
    if let Ok(table) = source.table("abmc_audit_lineitem") {
        let at = |column: &str| table.columns().iter().position(|c| c.name() == column);
        if let (Some(tx), Some(rev), Some(amt)) = (at("transaction_id"), at("revision_num"), at("amount_amt")) {
            has_amount = table.definition().row_count() > 0;
            let (own, acc) = (at("is_source_bool"), at("account_id"));
            for row in table.rows().flatten() {
                let v = row.values();
                let (Some(tx), Some(rev), Some(amount)) = (v[tx].as_i64(), v[rev].as_i64(), v[amt].as_decimal()) else { continue };
                let own = own.and_then(|i| v[i].as_bool()).unwrap_or(false);
                let size = amount.to_string().parse::<f64>().unwrap_or(0.0).abs();
                let kept = sums.entry((tx, rev)).or_insert((false, -1.0, String::new(), None));
                if (own && !kept.0) || (own == kept.0 && size > kept.1) {
                    *kept = (own, size, amount.to_string(), acc.and_then(|i| v[i].as_i64()));
                }
            }
        }
    }
    let parties: Vec<usize> = ["vendor_id", "employee_id", "customer_id", "other_id", "name_id"].iter().filter_map(|c| at(c)).collect();
    let (tx, rev) = (at("transaction_id"), at("revision_num"));
    for row in table.rows().flatten() {
        let v = row.values();
        let int = |i: Option<usize>| i.and_then(|i| v[i].as_i64());
        let txt = |i: Option<usize>| i.and_then(|i| v[i].as_str()).map(str::to_owned);
        let Some(id) = int(tx) else { continue };
        let revision = int(rev).unwrap_or(0);
        let line = sums.get(&(id, revision));
        let kind = int(at("transaction_view_type")).or(int(at("transaction_type")));
        lines.put(&json!({
            "id": id.to_string(), "revision": revision,
            "type": kind.map(|k| qbw::transactions::TransactionKind::from_code(k).to_string()),
            "time": int(at("modtimestamp_tms")), "user": txt(at("mod_user_name")),
            "delete_time": int(at("delete_tms")).filter(|t| *t > 0), "delete_user": txt(at("delete_user_name")),
            "date": at("transaction_date").and_then(|i| v[i].as_date()).map(|d| d.to_string()),
            "num": txt(at("doc_num")), "memo": txt(at("memo")),
            "name": parties.iter().find_map(|&i| v[i].as_i64().and_then(|n| names.get(&n)).cloned()),
            "amount": line.map(|l| l.2.clone()), "account": line.and_then(|l| l.3).and_then(|a| accounts.get(&a).cloned()),
        }))?;
    }
    lines.end()?;
    let mut have = Vec::new();
    for (column, what) in [("modtimestamp_tms", "time"), ("mod_user_name", "user"), ("delete_tms", "deleted"), ("transaction_date", "date"), ("doc_num", "number")] {
        if at(column).is_some() {
            have.push(what);
        }
    }
    if !parties.is_empty() { have.push("name"); }
    if has_amount { have.push("amount"); }
    Ok(have)
}

fn section(s: &Section, account: &impl Fn(AccountId) -> String) -> Value {
    fn rows(all: &[SectionAccount], depth: usize, account: &impl Fn(AccountId) -> String, out: &mut Vec<Value>) {
        for a in all {
            out.push(json!({ "account": account(a.account), "depth": depth, "amount": m(a.amount), "total": m(a.total) }));
            rows(&a.children, depth + 1, account, out);
        }
    }
    let mut out = Vec::new();
    rows(&s.accounts, 0, account, &mut out);
    json!({ "title": s.account_type.to_string(), "rows": out, "total": m(s.total) })
}

fn aged(a: &Aged) -> Value {
    json!({ "amounts": a.amounts.iter().map(|x| m(*x)).collect::<Vec<_>>(), "total": m(a.total) })
}

fn reports(company: &Company, out: &mut Map<String, Value>, gaps: &mut Vec<Value>, account: &impl Fn(AccountId) -> String, name: &impl Fn(NameId) -> String) -> Res<()> {
    let Some(days) = company.transaction_days()? else {
        return Ok(());
    };
    let (Some(first), Some(last)) = (days.first(), days.last()) else {
        return Ok(());
    };
    out.insert("days".into(), json!({ "first": first.to_string(), "last": last.to_string() }));
    let mut years: Vec<Period> = Vec::new();
    let mut day = first;
    while day <= last && years.len() < 60 {
        let year = company.fiscal_year(day)?;
        let end = year.last();
        years.push(year);
        match end.and_then(|end| end.succ_opt()) {
            Some(next) => day = next,
            None => break,
        }
    }
    part(out, gaps, "balance_sheets", years.iter().map(|year| {
        let b = company.balance_sheet(year.last().unwrap_or(last).min(last))?;
        let (earlier, amount) = match &b.equity.earlier_profit {
            EarlierProfit::InAccount { account: a, amount } => (account(*a), *amount),
            EarlierProfit::Alone(amount) => ("Earlier profit".to_owned(), *amount),
            _ => ("Earlier profit".to_owned(), Money::zero(b.equity.net_income.currency())),
        };
        Ok(json!({
            "as_of": b.as_of.to_string(),
            "assets": [section(&b.assets.bank, account), section(&b.assets.accounts_receivable, account), section(&b.assets.other_current_assets, account), section(&b.assets.fixed_assets, account), section(&b.assets.other_assets, account)],
            "total_assets": m(b.assets.total),
            "liabilities": [section(&b.liabilities.accounts_payable, account), section(&b.liabilities.credit_cards, account), section(&b.liabilities.other_current_liabilities, account), section(&b.liabilities.long_term_liabilities, account)],
            "total_liabilities": m(b.liabilities.total), "equity": section(&b.equity.accounts, account),
            "earlier_profit": { "account": earlier, "amount": m(amount) }, "net_income": m(b.equity.net_income),
            "total_equity": m(b.equity.total), "liabilities_and_equity": m(b.liabilities_and_equity), "unplaced": m(b.unplaced),
        }))
    }).collect::<qbw::Result<Vec<_>>>().map(Value::Array));
    part(out, gaps, "profit_and_loss", years.iter().map(|year| {
        let p = company.profit_and_loss(*year)?;
        Ok(json!({
            "from": opt(year.first()), "to": opt(year.last()),
            "sections": [section(&p.income, account), section(&p.cost_of_goods_sold, account), section(&p.expense, account), section(&p.other_income, account), section(&p.other_expense, account)],
            "gross_profit": m(p.gross_profit), "net_ordinary": m(p.net_ordinary_income), "net_income": m(p.net_income), "unplaced": m(p.unplaced),
        }))
    }).collect::<qbw::Result<Vec<_>>>().map(Value::Array));
    part(out, gaps, "trial_balance", company.trial_balance(last).map(|t| json!({
        "as_of": t.as_of.to_string(), "debits": m(t.debits), "credits": m(t.credits),
        "rows": t.rows.iter().map(|r| json!({ "account": r.account.map_or("Earlier profit".to_owned(), account), "balance": m(r.balance) })).collect::<Vec<_>>(),
    })));
    for (key, side) in [("receivable", Side::Receivable), ("payable", Side::Payable)] {
        part(out, gaps, &format!("aging_{key}"), company.aging(side, &AgingOptions::new(last)).map(|a| json!({
            "as_of": a.day.to_string(),
            "buckets": a.buckets.iter().map(|b| match (b.first, b.last) {
                (Some(f), Some(l)) => format!("{f} to {l} days"), (Some(f), None) => format!("{f} days or more"), (None, _) => "Not yet due".to_owned(),
            }).collect::<Vec<_>>(),
            "rows": a.rows.iter().map(|r| json!({ "name": r.name.map(name), "aged": aged(&r.home_aged) })).collect::<Vec<_>>(),
            "totals": aged(&a.totals),
        })));
        part(out, gaps, &format!("open_{key}"), company.open_items(side, AsOf::Latest).map(|o| o.items.iter().map(|i| json!({
            "type": i.kind.to_string(), "date": i.date.to_string(), "num": i.number, "name": i.name.map(name), "due": opt(i.due_date), "open": m(i.open),
        })).collect()));
    }
    Ok(())
}

fn stock(company: &Company, out: &mut Map<String, Value>, gaps: &mut Vec<Value>) {
    let Ok(items) = company.items() else { return };
    out.insert("items".into(), items.iter().map(|i| json!({ "name": items.full_name(i.id), "kind": i.kind.to_string(), "active": i.is_active })).collect());
    part(out, gaps, "stock", company.stock().map(|s| s.rows.iter().map(|r| json!({
        "item": items.full_name(r.item), "on_hand": r.on_hand.to_string(), "value": m(r.value), "average_cost": om(r.average_cost),
        "counted": r.counted.to_string(), "on_order": r.on_order.to_string(),
    })).collect()));
    for (key, side) in [("sales_orders", Side::Receivable), ("purchase_orders", Side::Payable)] {
        part(out, gaps, key, company.open_orders(side).map(|o| o.lines.iter().map(|r| json!({
            "date": r.date.to_string(), "num": r.number, "name": r.name.and_then(|n| company.names().ok()?.full_name(n)),
            "open": r.open.to_string(), "ordered": r.ordered.to_string(),
        })).collect()));
    }
}

/// The short lists, such as classes, terms, currencies and payment methods.
fn lists(company: &Company, out: &mut Map<String, Value>, gaps: &mut Vec<Value>) {
    let mut all = Map::new();
    for kind in qbw::lists::ListKind::ALL {
        match company.small_list(*kind) {
            Ok(list) => {
                all.insert(format!("{kind:?}"), list.entries.iter().map(|e| json!({ "name": e.full_name, "active": e.is_active })).collect());
            }
            Err(error) => gaps.push(json!({ "part": format!("{kind:?}"), "reason": error.to_string() })),
        }
    }
    out.insert("lists".into(), Value::Object(all));
}

fn cell(value: &Stored) -> Value {
    if value.is_null() {
        Value::Null
    } else if let Some(b) = value.as_bool() {
        json!(b)
    } else if let Some(n) = value.as_i64() {
        json!(n)
    } else if let Some(s) = value.as_str() {
        json!(s)
    } else if let Some(b) = value.as_bytes() {
        json!(format!("({} bytes)", b.len()))
    } else {
        text(value)
    }
}

/// Some rows of any table of the file, as they are stored.
fn page(company: &Company, table: &str, first: usize, rows: usize) -> Res<Value> {
    let table = company.source().table(table)?;
    let mut out = Vec::new();
    let mut unread = 0;
    for row in table.rows().skip(first).take(rows.min(1000)) {
        match row {
            Ok(row) => out.push(row.values().iter().map(cell).collect::<Vec<_>>()),
            Err(_) => unread += 1,
        }
    }
    Ok(json!({
        "table": table.name(), "total": table.definition().row_count(), "unread": unread, "rows": out,
        "columns": table.columns().iter().map(|c| json!({ "name": c.name(), "type": c.sql_type() })).collect::<Vec<_>>(),
    }))
}

fn csv(company: &Company, table: &str, to: &str) -> Res<()> {
    let table = company.source().table(table)?;
    let mut file = BufWriter::new(File::create(to)?);
    let quote = |s: &str| format!("\"{}\"", s.replace('"', "\"\""));
    let head: Vec<String> = table.columns().iter().map(|c| quote(c.name())).collect();
    file.write_all(b"\xef\xbb\xbf")?;
    writeln!(file, "{}", head.join(","))?;
    for row in table.rows().flatten() {
        let cells: Vec<String> = row.values().iter().map(|v| match cell(v) {
            Value::Null => String::new(),
            // A leading sign would let a spreadsheet run the text as a formula.
            Value::String(s) if v.as_str().is_some() && s.starts_with(['=', '+', '-', '@', '\t']) => quote(&format!("'{s}")),
            Value::String(s) => quote(&s),
            other => other.to_string(),
        }).collect();
        writeln!(file, "{}", cells.join(","))?;
    }
    Ok(file.flush()?)
}
