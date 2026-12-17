import re,io,csv,json,sys
def escape(s):
    return ("'" if re.match(r'^\s*[+=@-]',s) else '')+s
cases=0
multi=0
empty=0
names=0
totals=0
for line in sys.stdin:
    x=json.loads(line)
    b,p,n=x['b'],x['p'],x['baseline']
    rows=list(csv.DictReader(io.StringIO(x['out'])))
    cases+=1
    assert len(rows)>=len(b['shelters'])
    totals+=len(rows)
    for s in b['shelters']:
        group=[r for r in rows if r['Shelter ID']==s['id']]
        assert group
        multi+=len(group)>1
        for r in group:
            assert len(r)==14
            assert int(r['Delay (min)'])==b['delay'] and int(r['Stock'])==b['stock']
            assert r['Shelter']==escape(s['name'])
            assert int(r['Closes (min)'])==s['closes']
            assert r['Priority']==s['priority']
            names+=r['Shelter']!=s['name']
        field=lambda key:sum(int(r[key] or 0) for r in group)
        assert field('Requested')==s['need']
        assert field('Load')==field('Planned')==p['coverage'][s['id']]
        assert field('Unmet')==s['need']-field('Load')
        assert field('Nearest first')==n['coverage'][s['id']]
        detail=[t for t in p['trips'] if t['shelter']==s['id']]
        if not detail:
            assert not group[0]['Volunteer'] and not group[0]['ETA (min)']
            empty+=1
        else:
            assert len(detail)==len(group)
            for r,t in zip(group,detail):
                name=next(d['name'] for d in b['drivers'] if d['id']==t['driver'])
                assert r['Volunteer']==escape(name)
                assert int(r['Load'])==t['quantity'] and int(r['ETA (min)'])==t['eta']
                names+=r['Volunteer']!=name
print('CSV checks passed for',cases,'cases,',totals,'rows,',multi,'multi-trip shelter groups,',empty,'unserved shelter groups,',names,'formula-like names protected')
if cases != 253: raise RuntimeError("Expected 253 CSV fixtures")
