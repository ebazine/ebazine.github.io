//! Fills the synthetic company with rows from a JSON file. Used only to build
//! Crookbook's demo company. Added to qbw-synthetic by reader/mkqbw/build.sh.

use serde_json::Value;

use crate::company::books::columns::{self, EMPLOYEE_AND_OTHER, PURCHASE_LINES, VIEW_TYPE};
use crate::company::books::literal::{Literal, Values};
use crate::company::books::table::Table;

const SHARED: &[&str] = &["CF_SYSINFO", "abmc_currency", "cf_pref_attribute"];

pub(super) fn tables(books: Vec<Table>, json: &str) -> Vec<Table> {
    let data: Value = serde_json::from_str(json).expect("the input is JSON");
    let data = data.as_object().expect("the input is an object of tables");
    let mut out: Vec<Table> = Vec::new();
    for table in books {
        if table.name() == "abmc_audit_header" {
            continue;
        }
        if SHARED.contains(&table.name()) {
            out.push(table);
            continue;
        }
        let rows = rows(data.get(table.name()));
        out.push(table.emptied().without_currency().rows(Vec::new(), rows));
    }
    for table in more() {
        let rows = rows(data.get(table.name()));
        out.push(table.rows(Vec::new(), rows));
    }
    for name in data.keys() {
        assert!(out.iter().any(|t| t.name() == name), "no table {name}");
    }
    out
}

fn rows(rows: Option<&Value>) -> Vec<Values> {
    let Some(rows) = rows.and_then(Value::as_array) else {
        return Vec::new();
    };
    rows.iter()
        .map(|row| {
            let row = row.as_object().expect("a row is an object");
            row.iter().map(|(column, value)| (leak(column), literal(value))).collect()
        })
        .collect()
}

fn leak(text: &str) -> &'static str {
    Box::leak(text.to_owned().into_boxed_str())
}

fn literal(value: &Value) -> Literal {
    match value {
        Value::Bool(flag) => Literal::Flag(*flag),
        Value::Number(n) => Literal::Whole(i32::try_from(n.as_i64().expect("whole")).expect("fits")),
        Value::String(text) => Literal::Text(leak(text)),
        _ => Literal::Null,
    }
}

/// The audit trail with a header and lines for every saved version. Only the
/// columns of times and users are known from the qbw library. The others follow
/// the names that all transaction tables share.
fn more() -> Vec<Table> {
    vec![
        columns::headers("es_paycheck", &[VIEW_TYPE, EMPLOYEE_AND_OTHER]),
        columns::lines("es_paycheck", PURCHASE_LINES),
        Table::new("abmc_audit_header", &["
            transaction_id integer key
            revision_num integer key
            transaction_view_type smallint null
            transaction_date date null
            doc_num varchar(21) null
            memo varchar(4096) null
            customer_id integer null
            vendor_id integer null
            employee_id integer null
            other_id integer null
            modtimestamp_tms integer null
            mod_user_id integer null
            mod_user_name varchar(128) null
            delete_tms integer null
            delete_user_id integer null
            delete_user_name varchar(128) null
        "]),
        Table::new("abmc_audit_lineitem", &["
            target_id integer key
            revision_num integer key
            transaction_id integer
            is_source_bool bit
            account_id integer null
            amount_amt numeric(20,5) null
        "]),
    ]
}
