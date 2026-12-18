const test = require('node:test');
const assert = require('node:assert/strict');
const { parseMarkdownPost, normalizeRoute } = require('../static/post-utils.js');

test('parseMarkdownPost extracts frontmatter and body content', () => {
  const markdown = `---\ntitle: "Building Mocker"\ndate: 2025-06-01\ndescription: "A short note"\ncollections: ["posts"]\ntags: ["systems", "C++"]\n---\n\n# Hello world\n\nThis is a paragraph.`;

  const post = parseMarkdownPost(markdown, 'mocker-cpu-emulator');
  assert.equal(post.title, 'Building Mocker');
  assert.equal(post.slug, 'mocker-cpu-emulator');
  assert.match(post.html, /Hello world/);
  assert.match(post.html, /This is a paragraph/);
});

test('normalizeRoute resolves post URLs', () => {
  assert.equal(normalizeRoute('/'), '/');
  assert.equal(normalizeRoute('/posts'), '/posts');
  assert.equal(normalizeRoute('/posts/'), '/posts');
  assert.equal(normalizeRoute('/posts/mocker-cpu-emulator'), '/posts/mocker-cpu-emulator');
});

test('parseMarkdownPost resolves relative images against the posts directory', () => {
  const markdown = 'Here is an image:\n\n![diagram](image1.png)';
  const post = parseMarkdownPost(markdown, 'mocker-cpu-emulator');
  assert.match(post.html, /src="\/content\/posts\/image1\.png"/);
});

test('inline links support code labels and escape their destinations', () => {
  const post = parseMarkdownPost(
    'Read [`subghz_receiver_decode()`](https://example.org/docs?a=1&b=2) and [the docs](https://example.org).',
    'links'
  );
  assert.match(post.html, /<a href="https:\/\/example\.org\/docs\?a=1&amp;b=2"[^>]*><code>subghz_receiver_decode\(\)<\/code><\/a>/);
  assert.match(post.html, /<a href="https:\/\/example\.org"[^>]*>the docs<\/a>/);
});

test('inline code is escaped and not interpreted as markdown', () => {
  const post = parseMarkdownPost('Run `<a> **literal**`.', 'code');
  assert.match(post.html, /<code>&lt;a&gt; \*\*literal\*\*<\/code>/);
});
