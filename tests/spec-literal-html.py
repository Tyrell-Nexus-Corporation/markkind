"""Project authored HTML to literal text using the pinned reference parsers, never Marked."""
import json
from html import escape
from pathlib import Path
import subprocess
import sys
from typing import TypedDict
from xml.etree import ElementTree


class Example(TypedDict):
    example: int
    markdown: str
    html: str
    extensions: list[str]


def run(command: list[str], source: str = '') -> str:
    return subprocess.run(command, input=source, text=True, encoding='utf-8',
                          capture_output=True, check=True, timeout=10).stdout


def reference(command: str, row: Example) -> str:
    # Only the original '<' can introduce authored markup in Markdown. For ordinary
    # syntax the published HTML, not another parser's output, is the oracle.
    if '<' not in row['markdown']:
        return row['html']
    flags = [arg for name in row.get('extensions', [])
             for arg in ('-e', 'tasklist' if name == 'disabled' else name)]
    args = [command, *flags]
    safe = run(args, row['markdown'])
    marker = '<!-- raw HTML omitted -->'
    if marker not in safe:
        return row['html']
    # Calibrate the reference on this exact example before trusting its distinction
    # between a Markdown-generated element and an identical tag typed by the author.
    if normalize_html(run([*args, '--unsafe'], row['markdown'])) != normalize_html(row['html']):
        raise ValueError(f"{command} {row['example']}: reference disagrees with pinned HTML")
    # Only cmark-generated XML from the hash-pinned fixtures enters this parser.
    # ElementTree does not fetch the optional external CommonMark DTD.
    root = ElementTree.fromstring(run([*args, '--to', 'xml'], row['markdown']))
    literals: list[str] = []

    def visit(node: ElementTree.Element) -> None:
        name = node.tag.rsplit('}', 1)[-1]
        if name == 'image':  # cmark already flattened the whole description into alt text
            return
        if name == 'html_block':
            literals.append('<pre>' + escape((node.text or '').removesuffix('\n')) + '</pre>')
        elif name == 'html_inline':
            literals.append(escape(node.text or ''))
        else:
            for child in node:
                visit(child)

    visit(root)
    pieces = safe.split(marker)
    if len(pieces) != len(literals) + 1:
        raise ValueError(f"{command} {row['example']}: unaccounted raw HTML")
    return pieces[0] + ''.join(text + suffix for text, suffix in zip(literals, pieces[1:], strict=True))


if __name__ == '__main__':
    # The caller checks the vendored upstream comparator's hash before invoking us.
    sys.path.insert(0, str(Path(__file__).parent / 'fixtures' / 'upstream'))
    from commonmark_normalize import normalize_html

    program, version = {'commonmark': ('cmark', '0.31.2'),
                        'github': ('cmark-gfm', '0.29.0.gfm.13')}[sys.argv[1]]
    try:
        installed = run([program, '--version']).split()[:2]
    except FileNotFoundError:
        installed = []
    if installed != [program, version]:
        raise SystemExit(f'The reader corpus check requires {program} {version} on PATH')
    json.dump([reference(program, row) for row in json.load(sys.stdin)], sys.stdout)
