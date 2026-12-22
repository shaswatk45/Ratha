using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace Ratha
{
    /// <summary>
    /// A parsed JSON value. Missing keys give an empty node, so chains like d["rul"]["mean"].Num are safe.
    /// (Unity's JsonUtility cannot read the dictionaries this API uses.)
    /// </summary>
    public sealed class Node
    {
        private static readonly Node Empty = new Node(null);
        private readonly object _v;
        private Node(object v) { _v = v; }

        public Node this[string key] => _v is Dictionary<string, Node> d && d.TryGetValue(key, out var n) ? n : Empty;
        public Node this[int i] => _v is List<Node> l && i >= 0 && i < l.Count ? l[i] : Empty;

        public bool IsNull => _v == null;
        public double Num => _v is double d ? d : 0;
        public float F => (float)Num;
        public string Str => _v as string ?? "";
        public bool Bool => _v is bool b && b;
        public IReadOnlyList<Node> Items => _v as List<Node> ?? (IReadOnlyList<Node>)Array.Empty<Node>();
        public IEnumerable<KeyValuePair<string, Node>> Fields => _v as Dictionary<string, Node> ?? new Dictionary<string, Node>();

        // ---------- reading ----------
        public static Node Parse(string s)
        {
            int i = 0;
            var n = Value(s, ref i);
            Space(s, ref i);
            if (i != s.Length) throw new FormatException("unexpected text after JSON at " + i);
            return n;
        }

        private static void Space(string s, ref int i) { while (i < s.Length && char.IsWhiteSpace(s[i])) i++; }

        private static void Expect(string s, ref int i, string word)
        {
            if (string.CompareOrdinal(s, i, word, 0, word.Length) != 0) throw new FormatException("bad JSON at " + i);
            i += word.Length;
        }

        private static Node Value(string s, ref int i)
        {
            Space(s, ref i);
            if (i >= s.Length) throw new FormatException("unexpected end of JSON");
            switch (s[i])
            {
                case '{':
                    var d = new Dictionary<string, Node>();
                    i++; Space(s, ref i);
                    while (s[i] != '}')
                    {
                        Space(s, ref i);
                        var key = Text(s, ref i);
                        Space(s, ref i); Expect(s, ref i, ":");
                        d[key] = Value(s, ref i);
                        Space(s, ref i);
                        if (s[i] == ',') i++; else if (s[i] != '}') throw new FormatException("bad JSON object at " + i);
                    }
                    i++;
                    return new Node(d);
                case '[':
                    var l = new List<Node>();
                    i++; Space(s, ref i);
                    while (s[i] != ']')
                    {
                        l.Add(Value(s, ref i));
                        Space(s, ref i);
                        if (s[i] == ',') i++; else if (s[i] != ']') throw new FormatException("bad JSON array at " + i);
                    }
                    i++;
                    return new Node(l);
                case '"': return new Node(Text(s, ref i));
                case 't': Expect(s, ref i, "true"); return new Node(true);
                case 'f': Expect(s, ref i, "false"); return new Node(false);
                case 'n': Expect(s, ref i, "null"); return Empty;
                default:
                    int start = i;
                    while (i < s.Length && "+-0123456789.eE".IndexOf(s[i]) >= 0) i++;
                    return new Node(double.Parse(s.Substring(start, i - start), NumberStyles.Float, CultureInfo.InvariantCulture));
            }
        }

        private static string Text(string s, ref int i)
        {
            Expect(s, ref i, "\"");
            var b = new StringBuilder();
            for (; s[i] != '"'; i++)
            {
                if (s[i] != '\\') { b.Append(s[i]); continue; }
                switch (s[++i])
                {
                    case 'n': b.Append('\n'); break;
                    case 't': b.Append('\t'); break;
                    case 'r': b.Append('\r'); break;
                    case 'b': b.Append('\b'); break;
                    case 'f': b.Append('\f'); break;
                    case 'u': b.Append((char)int.Parse(s.Substring(i + 1, 4), NumberStyles.HexNumber, CultureInfo.InvariantCulture)); i += 4; break;
                    default: b.Append(s[i]); break;
                }
            }
            i++;
            return b.ToString();
        }

        // ---------- writing ----------
        /// <summary>Builds an object from alternating keys and values: Json.Obj("speed", 1, "on", true).</summary>
        public static string Obj(params object[] pairs)
        {
            var b = new StringBuilder("{");
            for (int i = 0; i < pairs.Length; i += 2)
            {
                if (i > 0) b.Append(',');
                Write(b, (string)pairs[i]); b.Append(':'); Write(b, pairs[i + 1]);
            }
            return b.Append('}').ToString();
        }

        /// <summary>Marks a string as ready-made JSON for Obj.</summary>
        public readonly struct Raw { public readonly string Json; public Raw(string json) { Json = json; } }

        private static void Write(StringBuilder b, object v)
        {
            switch (v)
            {
                case null: b.Append("null"); break;
                case bool x: b.Append(x ? "true" : "false"); break;
                case Raw r: b.Append(r.Json); break;
                case string s:
                    b.Append('"');
                    foreach (var c in s)
                        if (c == '"' || c == '\\') b.Append('\\').Append(c);
                        else if (c < ' ') b.Append("\\u").Append(((int)c).ToString("x4"));
                        else b.Append(c);
                    b.Append('"');
                    break;
                default: b.Append(Convert.ToString(v, CultureInfo.InvariantCulture)); break;
            }
        }
    }
}
