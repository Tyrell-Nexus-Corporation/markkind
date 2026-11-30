# Harbor code notebook

These examples are text, never commands. Highlighting does not approve resources.

```javascript
// Harbor lanterns stay local.
const harbor = "North quay";
const depth = 42;
function signal() { return harbor; }
```

## Other bundled languages

```ts
const harbor: string = "North quay";
```

```json
{"harbor": "North quay", "depth": 42, "open": true}
```

```py
def signal():
    return "North quay" # safe
```

```sh
echo "$HOME" # example only
```

```css
body { color: red; }
```

```html
<script src="/never.js">fetch('/never-fetch')</script>
<img src="/never.png" onerror="globalThis.compromised=true">
```

```yaml
title: Harbor
open: true
```

```sql
SELECT name FROM harbor WHERE depth = 42;
```

```rust
fn main() { let harbor = "North"; }
```

```go
package main
func main() { return }
```

```java
class Harbor { int depth = 42; }
```

```c
int main() { return 42; }
```

```cpp
class Harbor { public: int depth = 42; };
```

```diff
- old harbor
+ new harbor
```

## Plain fallback

```unknown
Unknown harbor stays plain <b>with its tags</b>.
```

```
No label stays plain: const harbor = 42;
```

```javascript"onclick="alert(1)
Hostile label stays plain <img src="/hostile.png">.
```

```json
not json <script>fetch('/bad-json')</script>
```

## Unicode and nested examples

```js
const שלום = "مرحبا 日本語 café 👋";
const literal = "<b>harbor</b> &amp; &#10;";
```

> ```js
> const nested = "Quoted harbor";
> ```

- Nested list

  ```python
  print("List harbor")
  ```

````text
```mermaid
flowchart LR
A[Literal] --> B[Not a diagram]
```
````

## Engine ownership

```math
x^2
```

```mermaid
flowchart LR
A[Dock] --> B[Boat]
```

## Technical stays Technical

:::note
Berth
: A safe place for a boat.
:::

![Unapproved flag](/flag.png)
