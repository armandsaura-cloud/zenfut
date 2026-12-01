import json, sys

def val(v):
    if "stringValue" in v: return v["stringValue"]
    if "integerValue" in v: return int(v["integerValue"])
    if "doubleValue" in v: return v["doubleValue"]
    if "booleanValue" in v: return v["booleanValue"]
    if "nullValue" in v: return None
    if "timestampValue" in v: return v["timestampValue"]
    if "mapValue" in v: return {k: val(x) for k, x in v["mapValue"].get("fields", {}).items()}
    if "arrayValue" in v: return [val(x) for x in v["arrayValue"].get("values", [])]
    if "referenceValue" in v: return v["referenceValue"]
    return v

def doc_to_dict(doc):
    return {k: val(x) for k, x in doc.get("fields", {}).items()}

if __name__ == "__main__":
    fn = sys.argv[1]; idx = int(sys.argv[2]) if len(sys.argv) > 2 else 0
    d = json.load(open(fn, encoding="utf-8"))
    doc = d["documents"][idx]
    obj = doc_to_dict(doc)
    print("DOC", doc["name"].split("/documents/")[1])
    print(json.dumps(obj, ensure_ascii=False, indent=1)[:2500])
