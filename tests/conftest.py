import os
import tempfile
os.environ['INVOICE_DATA_DIR'] = tempfile.mkdtemp(prefix='invoice-tests-')
