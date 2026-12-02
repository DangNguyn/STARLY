import json,struct,numpy as np
CT={5126:np.float32,5123:np.uint16,5125:np.uint32,5121:np.uint8}
NC={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}
class GLB:
    def __init__(s,path):
        b=open(path,'rb').read(); L=struct.unpack('<I',b[12:16])[0]
        s.j=json.loads(b[20:20+L]); s.bin=bytearray(b[20+L+8:20+L+8+struct.unpack('<I',b[20+L:20+L+4])[0]])
    def acc(s,i):
        a=s.j['accessors'][i]; bv=s.j['bufferViews'][a['bufferView']]
        dt=CT[a['componentType']]; n=NC[a['type']]; off=bv.get('byteOffset',0)+a.get('byteOffset',0)
        stride=bv.get('byteStride')
        if stride and stride!=n*np.dtype(dt).itemsize:
            raw=np.frombuffer(bytes(s.bin[off:off+stride*a['count']]),dtype=np.uint8).reshape(a['count'],stride)[:,:n*np.dtype(dt).itemsize]
            return np.frombuffer(raw.tobytes(),dtype=dt).reshape(a['count'],n)
        return np.frombuffer(bytes(s.bin[off:off+a['count']*n*np.dtype(dt).itemsize]),dtype=dt).reshape(a['count'],n) if n>1 else np.frombuffer(bytes(s.bin[off:off+a['count']*np.dtype(dt).itemsize]),dtype=dt).copy()
    def prims(s,mesh):
        out=[]
        for p in s.j['meshes'][mesh]['primitives']:
            P=s.acc(p['attributes']['POSITION']).astype(np.float64); N=s.acc(p['attributes']['NORMAL']).astype(np.float64)
            I=s.acc(p['indices']).astype(np.int64).reshape(-1,3)
            out.append((P,N,I,p['material']))
        return out
    def _view(s,data,target=None):
        while len(s.bin)%4: s.bin.append(0)
        off=len(s.bin); s.bin+=data
        v={'buffer':0,'byteOffset':off,'byteLength':len(data)}
        if target: v['target']=target
        s.j['bufferViews'].append(v); return len(s.j['bufferViews'])-1
    def add_acc(s,arr,kind,target=None):
        arr=np.ascontiguousarray(arr)
        if kind=='idx':
            small=arr.max()<65535
            arr=arr.astype(np.uint16 if small else np.uint32).ravel(); bv=s._view(arr.tobytes(),34963)
            a={'bufferView':bv,'componentType':5123 if small else 5125,'count':int(arr.size),'type':'SCALAR'}
        else:
            arr=arr.astype(np.float32); bv=s._view(arr.tobytes(),34962)
            a={'bufferView':bv,'componentType':5126,'count':int(arr.shape[0]),'type':{2:'VEC2',3:'VEC3'}[arr.shape[1]]}
            if kind=='pos': a['min']=arr.min(0).tolist(); a['max']=arr.max(0).tolist()
        s.j['accessors'].append(a); return len(s.j['accessors'])-1
    def add_image(s,png_bytes):
        bv=s._view(png_bytes); s.j.setdefault('images',[]).append({'bufferView':bv,'mimeType':'image/png'})
        s.j.setdefault('samplers',[{'magFilter':9729,'minFilter':9987,'wrapS':10497,'wrapT':10497}])
        s.j.setdefault('textures',[]).append({'sampler':0,'source':len(s.j['images'])-1}); return len(s.j['textures'])-1
    def add_material(s,name,color,rough=0.7,tex=None,double=True,metal=0.0):
        m={'name':name,'pbrMetallicRoughness':{'baseColorFactor':list(color)+[1] if len(color)==3 else list(color),'metallicFactor':metal,'roughnessFactor':rough},'doubleSided':double}
        if tex is not None: m['pbrMetallicRoughness']['baseColorTexture']={'index':tex}
        s.j['materials'].append(m); return len(s.j['materials'])-1
    def add_mesh(s,name,parts):
        """parts: list of (P,N,I,material,UV or None)"""
        prims=[]
        for P,N,I,mat,UV in parts:
            at={'POSITION':P if isinstance(P,int) else s.add_acc(P,'pos'),'NORMAL':N if isinstance(N,int) else s.add_acc(N,'nrm')}
            if UV is not None: at['TEXCOORD_0']=s.add_acc(UV,'uv')
            prims.append({'attributes':at,'indices':s.add_acc(I,'idx'),'material':mat})
        s.j['meshes'].append({'name':name,'primitives':prims}); return len(s.j['meshes'])-1
    def node_index(s,name): return next(i for i,n in enumerate(s.j['nodes']) if n['name']==name)
    def add_wear(s,name,parent,mesh,translation=None):
        n={'name':name,'extras':{'wearMesh':mesh}}
        if translation is not None: n['translation']=list(translation)
        s.j['nodes'].append(n); i=len(s.j['nodes'])-1
        s.j['nodes'][s.node_index(parent)].setdefault('children',[]).append(i); return i
    def save(s,path):
        while len(s.bin)%4: s.bin.append(0)
        s.j['buffers'][0]['byteLength']=len(s.bin)
        js=json.dumps(s.j,separators=(',',':')).encode(); js+=b' '*((-len(js))%4)
        with open(path,'wb') as f:
            f.write(struct.pack('<3I',0x46546c67,2,12+8+len(js)+8+len(s.bin)))
            f.write(struct.pack('<2I',len(js),0x4e4f534a)); f.write(js)
            f.write(struct.pack('<2I',len(s.bin),0x004e4942)); f.write(bytes(s.bin))
