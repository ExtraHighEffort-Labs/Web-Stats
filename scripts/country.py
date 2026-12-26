"""Build a fixed-width local index from a DB-IP country CSV. No network calls."""
import csv, gzip, hashlib, ipaddress, os, re, struct, sys
from pathlib import Path

def compile_db(source, dest, expected=None):
    raw = gzip.open(source, 'rb') if source.suffix == '.gz' else source.open('rb')
    last = {4: -1, 6: -1}
    rows = {4: bytearray(), 6: bytearray()}
    digest = hashlib.sha1(usedforsecurity=False)
    with raw:
        for line in raw:
            digest.update(line)
            start, end, code = next(csv.reader([line.decode('ascii')]))
            a,b = ipaddress.ip_address(start), ipaddress.ip_address(end)
            if a.version != b.version or not last[a.version] < int(a) <= int(b) or not re.fullmatch('[A-Z]{2}',code):
                raise ValueError('Invalid country data or overlapping ranges')
            last[a.version] = int(b)
            rows[a.version].extend(a.packed+b.packed+code.encode('ascii'))
    if expected and digest.hexdigest() != expected.lower():
        raise ValueError('Unexpected uncompressed CSV checksum')
    if not rows[4] or not rows[6]:
        raise ValueError('Need both address families')
    with dest.open('xb') as out:
        out.write(struct.pack('>4sII',b'WSG1',len(rows[4])//10,len(rows[6])//34))
        out.write(rows[4])
        out.write(rows[6])
    print('Local IPv4/IPv6 country ranges',len(rows[4])//10,len(rows[6])//34)

if __name__=='__main__':
    if len(sys.argv) not in (3,4):sys.exit('country.py CSV[.gz] NEW_FILE [published CSV SHA1]')
    compile_db(Path(sys.argv[1]),Path(sys.argv[2]),*sys.argv[3:])
