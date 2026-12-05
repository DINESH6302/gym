package com.opengym.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * Adds columns introduced after a database was first created. schema.sql only runs
 * CREATE TABLE IF NOT EXISTS, which never changes a table that is already there, so an
 * existing database needs the new columns added here. Each step is safe to run on every start.
 */
@Component
@Order(0)
public class SchemaUpgrades implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(SchemaUpgrades.class);
    private final JdbcTemplate jdbc;

    public SchemaUpgrades(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void run(ApplicationArguments args) {
        addColumnIfMissing("custom_exercises", "data_json", "TEXT");
    }

    private void addColumnIfMissing(String table, String column, String type) {
        List<String> columns = jdbc.queryForList(
                "SELECT name FROM pragma_table_info('" + table + "')", String.class);
        if (columns.isEmpty() || columns.contains(column)) return;
        jdbc.execute("ALTER TABLE " + table + " ADD COLUMN " + column + " " + type);
        log.info("Schema upgrade: added {}.{}", table, column);
    }
}
