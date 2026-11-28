CREATE TABLE sync_devices (
    account TEXT NOT NULL REFERENCES accounts(id),
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    PRIMARY KEY(account,id),
    UNIQUE(account,name)
);
