using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using UnityEngine;
using UnityEngine.Rendering;

namespace Ratha
{
    /// <summary>
    /// Shapes and surface textures of the command base, exported from the web version by ml/export-base.mjs
    /// (the file format is described there), so both clients show the same base.
    /// </summary>
    public static class BaseModels
    {
        [StructLayout(LayoutKind.Sequential, Pack = 1)]
        private struct Vertex { public Vector3 Position; public uint Normal, Color, Surface; }   // 24 bytes, as in the file

        private static readonly VertexAttributeDescriptor[] Layout =
        {
            new VertexAttributeDescriptor(VertexAttribute.Position, VertexAttributeFormat.Float32, 3),
            new VertexAttributeDescriptor(VertexAttribute.Normal, VertexAttributeFormat.SNorm8, 4),
            new VertexAttributeDescriptor(VertexAttribute.Color, VertexAttributeFormat.UNorm8, 4),
            new VertexAttributeDescriptor(VertexAttribute.TexCoord0, VertexAttributeFormat.UNorm8, 4),
        };

        private static Dictionary<string, (Mesh Mesh, Vector3 Pivot)> _all;
        private static Node _plan;

        /// <summary>Solid blocks, plants and lamp positions, in the coordinates of the base plan (see BaseWorld.Place).</summary>
        public static Node Plan => _plan ??= Node.Parse(Resources.Load<TextAsset>("Base/plan").text);

        public static bool Has(string name) => All.ContainsKey(name);
        public static Mesh Mesh(string name) => All[name].Mesh;
        public static Vector3 Pivot(string name) => All[name].Pivot;

        private static Dictionary<string, (Mesh Mesh, Vector3 Pivot)> All
        {
            get
            {
                if (_all != null) return _all;
                _all = new Dictionary<string, (Mesh, Vector3)>();
                Read("Base/world"); Read("Base/vehicles");
                return _all;
            }
        }

        private static byte[] Unpack(string resource)
        {
            using var zip = new GZipStream(new MemoryStream(Resources.Load<TextAsset>(resource).bytes), CompressionMode.Decompress);
            using var all = new MemoryStream();
            zip.CopyTo(all);
            return all.ToArray();
        }

        private static void Read(string resource)
        {
            var data = Unpack(resource);
            int at = 2;
            int Int() { at += 4; return BitConverter.ToInt32(data, at - 4); }
            float Float() { at += 4; return BitConverter.ToSingle(data, at - 4); }
            for (int left = BitConverter.ToUInt16(data, 0); left > 0; left--)
            {
                var name = Encoding.ASCII.GetString(data, at + 1, data[at]);
                at += 1 + data[at];
                var pivot = new Vector3(Float(), Float(), Float());
                var vertices = MemoryMarshal.Cast<byte, Vertex>(new ReadOnlySpan<byte>(data, at + 4, Int() * 24)).ToArray();
                at += vertices.Length * 24;
                var index = MemoryMarshal.Cast<byte, uint>(new ReadOnlySpan<byte>(data, at + 4, Int() * 4)).ToArray();
                at += index.Length * 4;
                _all[name] = (Build(name, vertices, index), pivot);
            }
        }

        /// <summary>
        /// Many copies of one shape as a single mesh; each copy has a place, a turn about the vertical (degrees) and a size.
        /// Done by hand because Mesh.CombineMeshes loses normals that are stored in one byte per axis.
        /// </summary>
        public static Mesh Join(string name, IEnumerable<(Vector3 At, float Turn, float Size)> copies)
        {
            using var source = UnityEngine.Mesh.AcquireReadOnlyMeshData(Mesh(name));
            var from = source[0].GetVertexData<Vertex>(); var triangles = source[0].GetIndexData<uint>();
            var vertices = new List<Vertex>(); var index = new List<uint>();
            foreach (var (at, turn, size) in copies)
            {
                var q = Quaternion.Euler(0, turn, 0); uint first = (uint)vertices.Count;
                for (int i = 0; i < from.Length; i++)
                {
                    var v = from[i]; uint n = v.Normal;
                    var d = q * new Vector3((sbyte)n, (sbyte)(n >> 8), (sbyte)(n >> 16));
                    v.Position = at + q * v.Position * size;
                    v.Normal = (byte)(sbyte)Mathf.RoundToInt(d.x) | (uint)(byte)(sbyte)Mathf.RoundToInt(d.y) << 8 | (uint)(byte)(sbyte)Mathf.RoundToInt(d.z) << 16;
                    vertices.Add(v);
                }
                for (int i = 0; i < triangles.Length; i++) index.Add(first + triangles[i]);
            }
            return Build(name, vertices.ToArray(), index.ToArray());
        }

        private static Mesh Build(string name, Vertex[] vertices, uint[] index)
        {
            var mesh = new Mesh { name = name, hideFlags = HideFlags.DontSave };
            mesh.SetVertexBufferParams(vertices.Length, Layout);
            mesh.SetVertexBufferData(vertices, 0, 0, vertices.Length);
            mesh.SetIndexBufferParams(index.Length, IndexFormat.UInt32);
            mesh.SetIndexBufferData(index, 0, 0, index.Length);
            mesh.SetSubMesh(0, new SubMeshDescriptor(0, index.Length));
            mesh.RecalculateBounds();
            return mesh;
        }

        /// <summary>The editor's preview destroys the shapes it showed; they are read again when needed.</summary>
        public static void Forget() => _all = null;

        /// <summary>One of Unity's simple shapes, told what it is made of. Kinds: 0 metal, 1 paint, 2 rubber, 3 glass, 4 cloth.</summary>
        public static Mesh Shape(PrimitiveType type, Color32 color, float rough, float metal, int kind)
        {
            var go = GameObject.CreatePrimitive(type);
            var from = go.GetComponent<MeshFilter>().sharedMesh;
            UnityEngine.Object.DestroyImmediate(go);
            color.a = 2;   // not a limb
            var m = new Mesh { name = type.ToString(), vertices = from.vertices, normals = from.normals, triangles = from.triangles, hideFlags = HideFlags.DontSave };
            m.colors32 = Enumerable.Repeat(color, m.vertexCount).ToArray();
            m.SetUVs(0, Enumerable.Repeat(new Vector4(rough, metal, kind * 32 / 255f, 1), m.vertexCount).ToArray());
            return m;
        }

        // ---------- textures ----------
        private const int Size = 256;

        /// <summary>Hands the shaders their noise textures and the surroundings that shiny things reflect.</summary>
        public static void SetTextures()
        {
            if (!_grunge)
            {
                var data = Unpack("Base/noise");
                _grunge = Noise(data, 0); _normal = Noise(data, Size * Size * 4);
                BuildSurroundings();
            }
            Shader.SetGlobalTexture("_Grunge", _grunge);
            Shader.SetGlobalTexture("_Nrm", _normal);
            Shader.SetGlobalTexture("_Env", _surroundings);
            Shader.SetGlobalVectorArray("_Amb", _ambient);
        }

        private static Texture2D _grunge, _normal;
        private static Cubemap _surroundings;
        private static readonly Vector4[] _ambient = new Vector4[6];

        private static Texture2D Noise(byte[] data, int from)
        {
            var t = new Texture2D(Size, Size, TextureFormat.RGBA32, true, true) { wrapMode = TextureWrapMode.Repeat, filterMode = FilterMode.Trilinear, anisoLevel = 4, hideFlags = HideFlags.DontSave };
            t.SetPixelData(data, 0, from);
            t.Apply(true, true);
            return t;
        }

        /// <summary>A dim hall with bright roof lights and daylight from the door, seen from its middle.</summary>
        private static Vector3 Radiance(Vector3 d)
        {
            Vector3 light = new Vector3(1, 0.871f, 0.631f), wall = new Vector3(0.069f, 0.061f, 0.034f), floor = new Vector3(0.258f, 0.203f, 0.120f), day = new Vector3(1, 0.693f, 0.352f);
            float k = Mathf.Min(23 / Mathf.Max(1e-5f, Mathf.Abs(d.x)), Mathf.Min(5 / Mathf.Max(1e-5f, Mathf.Abs(d.y)), 15 / Mathf.Max(1e-5f, Mathf.Abs(d.z))));
            var p = d * k;
            if (p.y > 4.99f) { foreach (float x in new[] { -9f, 2, 13 }) if (Mathf.Abs(p.x - x) < 2.1f && Mathf.Abs(p.z + 5) < 4.5f) return light * 14; return wall; }
            if (p.y < -4.99f) return floor * 0.8f;
            if (p.z > 14.99f && Mathf.Abs(p.x) < 4.5f && p.y < 2) return day * 7;
            if (Mathf.Abs(p.x) > 22.99f && Mathf.Abs(p.y - 3.5f) < 0.5f && Mathf.Abs(p.z - 4) < 6) return light * 3;
            return wall;
        }

        private static Vector3 Direction(int face, float u, float v) => (face switch
        {
            0 => new Vector3(1, -v, -u), 1 => new Vector3(-1, -v, u), 2 => new Vector3(u, 1, v), 3 => new Vector3(u, -1, -v), 4 => new Vector3(u, -v, 1), _ => new Vector3(-u, -v, -1),
        }).normalized;

        /// <summary>The reflection cube, blurrier in each smaller copy, and the soft light it gives from six sides.</summary>
        private static void BuildSurroundings()
        {
            const int n = 16;
            var dir = new Vector3[6 * n * n]; var light = new Vector3[dir.Length]; var weight = new float[dir.Length];
            Vector3 Average(int face, int x, int y, int size)
            {
                var sum = Vector3.zero;
                for (int j = 0; j < 16; j++) sum += Radiance(Direction(face, (x + (j % 4 + 0.5f) / 4) * 2 / size - 1, (y + (j / 4 + 0.5f) / 4) * 2 / size - 1));
                return sum / 16;
            }
            for (int i = 0; i < dir.Length; i++)
            {
                float u = (i % n + 0.5f) * 2 / n - 1, v = (i / n % n + 0.5f) * 2 / n - 1;
                dir[i] = Direction(i / n / n, u, v); light[i] = Average(i / n / n, i % n, i / n % n, n);
                weight[i] = 4f / (n * n) / Mathf.Pow(1 + u * u + v * v, 1.5f);
            }

            _surroundings = new Cubemap(32, TextureFormat.RGBAHalf, true) { filterMode = FilterMode.Trilinear, hideFlags = HideFlags.DontSave };
            for (int mip = 0; mip < 6; mip++)
            {
                int size = 32 >> mip; float rough = mip / 5f, power = mip == 0 ? 0 : 2 / Mathf.Pow(rough, 4) - 2 + 0.6f;
                for (int face = 0; face < 6; face++)
                {
                    var px = new Color[size * size];
                    for (int i = 0; i < px.Length; i++)
                    {
                        Vector3 c;
                        if (mip < 2) c = Average(face, i % size, i / size, size);
                        else
                        {
                            var d = Direction(face, (i % size + 0.5f) * 2 / size - 1, (i / size + 0.5f) * 2 / size - 1);
                            var sum = Vector3.zero; float all = 1e-6f;
                            for (int k = 0; k < dir.Length; k++) { float dot = Vector3.Dot(d, dir[k]); if (dot <= 0) continue; float w = Mathf.Pow(dot, power) * weight[k]; sum += light[k] * w; all += w; }
                            c = sum / all;
                        }
                        px[i] = new Color(c.x, c.y, c.z);
                    }
                    _surroundings.SetPixels(px, (CubemapFace)face, mip);
                }
            }
            _surroundings.Apply(false, true);

            var axes = new[] { Vector3.right, Vector3.left, Vector3.up, Vector3.down, Vector3.forward, Vector3.back };
            for (int a = 0; a < 6; a++)
            {
                var sum = Vector3.zero;
                for (int k = 0; k < dir.Length; k++) sum += light[k] * (Mathf.Max(0, Vector3.Dot(axes[a], dir[k])) * weight[k] / Mathf.PI);
                _ambient[a] = sum;
            }
        }
    }
}
