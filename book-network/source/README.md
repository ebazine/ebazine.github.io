# Daily Book Concept Network, source

By Elies Bazine. Live page: https://ebazine.github.io/book-network/

- `library.json`: the books, ideas and links. The only file to edit.
- `build_network.py`: checks the library, calculates the measures and writes the page. Python 3.9 or later, no packages needed.
- `page_template.html`: the page before the data is filled in.
- `d3_bundle.js`: parts of d3 by Mike Bostock, ISC licence, see `LICENSE-d3.txt`.

Build the website from this folder:

    python build_network.py --public --out ..

The fonts, Literata and Figtree, use the SIL Open Font Licence, see `../fonts`.
